-- Preparación para SENASA Res. 654/2026 (SIGTRAZAVET / Receta Veterinaria Electrónica).
-- SyncVete no envía datos a SENASA: ordena los datos y registra qué ya declaró la clínica.

ALTER TABLE public.prescriptions
  ADD COLUMN IF NOT EXISTS senasa_mode TEXT
    CHECK (senasa_mode IN ('botiquin', 'rve', 'no_aplica')),
  ADD COLUMN IF NOT EXISTS senasa_cuve TEXT
    CHECK (senasa_cuve IS NULL OR char_length(senasa_cuve) BETWEEN 4 AND 80),
  ADD COLUMN IF NOT EXISTS senasa_declared_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS senasa_declared_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.prescription_items
  ADD COLUMN IF NOT EXISTS presentation TEXT
    CHECK (presentation IS NULL OR char_length(presentation) <= 120),
  ADD COLUMN IF NOT EXISTS lot_number TEXT
    CHECK (lot_number IS NULL OR char_length(lot_number) <= 80),
  ADD COLUMN IF NOT EXISTS expires_at DATE;

ALTER TABLE public.inventory_movements
  ADD COLUMN IF NOT EXISTS senasa_declared_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS senasa_declared_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.save_prescription_senasa(
  p_prescription_id UUID,
  p_mode TEXT,
  p_items JSONB DEFAULT '[]'::jsonb
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id UUID := public.get_user_organization_id();
  v_rx public.prescriptions%ROWTYPE;
  v_item JSONB;
BEGIN
  IF v_org_id IS NULL OR NOT public.has_permission('clinical:write') THEN
    RAISE EXCEPTION 'Permiso denegado';
  END IF;

  SELECT * INTO v_rx FROM public.prescriptions
  WHERE id = p_prescription_id AND organization_id = v_org_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Receta no encontrada'; END IF;
  IF v_rx.status = 'anulada' THEN RAISE EXCEPTION 'La receta está anulada'; END IF;
  IF v_rx.senasa_declared_at IS NOT NULL THEN
    RAISE EXCEPTION 'La receta ya figura declarada. Quitá la marca para editarla';
  END IF;
  IF p_mode IS NULL OR p_mode NOT IN ('botiquin', 'rve', 'no_aplica') THEN
    RAISE EXCEPTION 'Elegí cómo se usó el producto';
  END IF;

  UPDATE public.prescriptions SET senasa_mode = p_mode WHERE id = v_rx.id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb))
  LOOP
    UPDATE public.prescription_items i
    SET
      presentation = NULLIF(btrim(COALESCE(v_item->>'presentation', '')), ''),
      -- La duración solo se completa si faltaba: no se reescribe lo recetado.
      duration = COALESCE(i.duration, NULLIF(btrim(COALESCE(v_item->>'duration', '')), '')),
      -- Una vez dispensada, el lote ya quedó asentado en el movimiento de stock.
      lot_number = CASE WHEN v_rx.status = 'activa'
        THEN NULLIF(btrim(COALESCE(v_item->>'lot_number', '')), '') ELSE i.lot_number END,
      expires_at = CASE WHEN v_rx.status = 'activa'
        THEN NULLIF(v_item->>'expires_at', '')::DATE ELSE i.expires_at END
    WHERE i.id = (v_item->>'id')::UUID
      AND i.prescription_id = v_rx.id
      AND i.deleted_at IS NULL;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.register_prescription_in_history(
  p_prescription_id UUID,
  p_detail TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id UUID := public.get_user_organization_id();
  v_rx public.prescriptions%ROWTYPE;
  v_entry_id UUID;
BEGIN
  IF v_org_id IS NULL OR NOT public.has_permission('clinical:write') THEN
    RAISE EXCEPTION 'Permiso denegado';
  END IF;

  SELECT * INTO v_rx FROM public.prescriptions
  WHERE id = p_prescription_id AND organization_id = v_org_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Receta no encontrada'; END IF;
  IF v_rx.status <> 'dispensada' THEN
    RAISE EXCEPTION 'Primero dispensá la receta';
  END IF;
  IF NULLIF(btrim(COALESCE(p_detail, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Falta el detalle de la receta';
  END IF;

  SELECT id INTO v_entry_id FROM public.clinical_entries
  WHERE id = v_rx.clinical_entry_id AND deleted_at IS NULL;
  IF FOUND THEN RETURN v_entry_id; END IF;

  INSERT INTO public.clinical_entries (
    organization_id, branch_id, patient_id, owner_id, recorded_by,
    entry_date, entry_type, title, treatment
  ) VALUES (
    v_org_id, v_rx.branch_id, v_rx.patient_id, v_rx.owner_id, auth.uid(),
    v_rx.dispensed_at, 'nota',
    'Medicación entregada · ' || COALESCE(v_rx.number, 'Receta'),
    btrim(p_detail)
  )
  RETURNING id INTO v_entry_id;

  UPDATE public.prescriptions SET clinical_entry_id = v_entry_id WHERE id = v_rx.id;
  RETURN v_entry_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_prescription_senasa_declared(
  p_prescription_id UUID,
  p_declared BOOLEAN,
  p_cuve TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id UUID := public.get_user_organization_id();
  v_rx public.prescriptions%ROWTYPE;
  v_cuve TEXT := NULLIF(btrim(COALESCE(p_cuve, '')), '');
BEGIN
  IF v_org_id IS NULL OR NOT public.has_permission('clinical:write') THEN
    RAISE EXCEPTION 'Permiso denegado';
  END IF;

  SELECT * INTO v_rx FROM public.prescriptions
  WHERE id = p_prescription_id AND organization_id = v_org_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Receta no encontrada'; END IF;

  IF NOT COALESCE(p_declared, false) THEN
    UPDATE public.prescriptions
    SET senasa_declared_at = NULL, senasa_declared_by = NULL, senasa_cuve = NULL
    WHERE id = v_rx.id;
    RETURN;
  END IF;

  IF v_rx.status = 'anulada' THEN RAISE EXCEPTION 'La receta está anulada'; END IF;
  IF v_rx.senasa_mode IS NULL OR v_rx.senasa_mode = 'no_aplica' THEN
    RAISE EXCEPTION 'Elegí cómo se usó el producto';
  END IF;
  IF v_rx.senasa_mode = 'botiquin' AND v_rx.status <> 'dispensada' THEN
    RAISE EXCEPTION 'Primero dispensá la receta para descontar el stock';
  END IF;
  IF v_rx.senasa_mode = 'rve' AND v_cuve IS NULL THEN
    RAISE EXCEPTION 'Ingresá el código CUVE de la receta electrónica';
  END IF;
  IF char_length(v_cuve) NOT BETWEEN 4 AND 80 THEN
    RAISE EXCEPTION 'El código CUVE no es válido';
  END IF;

  UPDATE public.prescriptions
  SET
    senasa_declared_at = now(),
    senasa_declared_by = auth.uid(),
    senasa_cuve = CASE WHEN v_rx.senasa_mode = 'rve' THEN v_cuve END
  WHERE id = v_rx.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_inventory_movement_senasa_declared(
  p_movement_id UUID,
  p_declared BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id UUID := public.get_user_organization_id();
BEGIN
  IF v_org_id IS NULL OR NOT public.has_permission('inventory:write') THEN
    RAISE EXCEPTION 'Permiso denegado';
  END IF;

  UPDATE public.inventory_movements
  SET
    senasa_declared_at = CASE WHEN p_declared THEN now() END,
    senasa_declared_by = CASE WHEN p_declared THEN auth.uid() END
  WHERE id = p_movement_id
    AND organization_id = v_org_id
    AND deleted_at IS NULL
    AND movement_type IN ('descarte', 'ajuste');

  IF NOT FOUND THEN RAISE EXCEPTION 'Movimiento no encontrado'; END IF;
END;
$$;

-- Igual que la versión anterior, pero asienta lote y vencimiento en el movimiento.
CREATE OR REPLACE FUNCTION public.dispense_prescription(
  p_prescription_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id UUID;
  v_rx public.prescriptions%ROWTYPE;
  v_item public.prescription_items%ROWTYPE;
  v_product public.inventory_products%ROWTYPE;
  v_before NUMERIC(14, 3);
  v_after NUMERIC(14, 3);
  v_reason TEXT;
BEGIN
  v_org_id := public.get_user_organization_id();
  IF v_org_id IS NULL OR NOT public.has_permission('clinical:write') THEN
    RAISE EXCEPTION 'Permiso denegado';
  END IF;

  SELECT * INTO v_rx
  FROM public.prescriptions
  WHERE id = p_prescription_id
    AND organization_id = v_org_id
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Receta no encontrada';
  END IF;

  IF v_rx.status = 'dispensada' THEN
    RETURN jsonb_build_object(
      'prescription_id', v_rx.id,
      'number', v_rx.number,
      'status', v_rx.status
    );
  END IF;

  IF v_rx.status <> 'activa' THEN
    RAISE EXCEPTION 'Solo se pueden dispensar recetas activas';
  END IF;

  v_reason := 'Receta ' || COALESCE(v_rx.number, v_rx.id::TEXT);

  FOR v_item IN
    SELECT *
    FROM public.prescription_items
    WHERE prescription_id = v_rx.id
      AND deleted_at IS NULL
    ORDER BY sort_order ASC
  LOOP
    IF v_item.inventory_product_id IS NULL OR v_item.quantity <= 0 THEN
      CONTINUE;
    END IF;

    SELECT * INTO v_product
    FROM public.inventory_products
    WHERE id = v_item.inventory_product_id
      AND organization_id = v_org_id
      AND deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Producto no encontrado: %', v_item.medication_name;
    END IF;

    v_before := v_product.quantity;
    IF v_before < v_item.quantity THEN
      RAISE EXCEPTION 'Stock insuficiente de %', v_item.medication_name;
    END IF;

    v_after := v_before - v_item.quantity;

    UPDATE public.inventory_products
    SET quantity = v_after
    WHERE id = v_product.id;

    INSERT INTO public.inventory_movements (
      organization_id,
      branch_id,
      product_id,
      movement_type,
      quantity,
      quantity_before,
      quantity_after,
      lot_number,
      expires_at,
      reason,
      performed_by
    )
    VALUES (
      v_org_id,
      v_product.branch_id,
      v_product.id,
      'salida',
      v_item.quantity,
      v_before,
      v_after,
      v_item.lot_number,
      v_item.expires_at,
      v_reason,
      auth.uid()
    );
  END LOOP;

  UPDATE public.prescriptions
  SET
    status = 'dispensada',
    dispensed_at = now(),
    dispensed_by = auth.uid()
  WHERE id = v_rx.id;

  RETURN jsonb_build_object(
    'prescription_id', v_rx.id,
    'number', v_rx.number,
    'status', 'dispensada'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_prescription_senasa(UUID, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_prescription_senasa(UUID, TEXT, JSONB) TO authenticated;
REVOKE ALL ON FUNCTION public.register_prescription_in_history(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_prescription_in_history(UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.set_prescription_senasa_declared(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_prescription_senasa_declared(UUID, BOOLEAN, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.set_inventory_movement_senasa_declared(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_inventory_movement_senasa_declared(UUID, BOOLEAN) TO authenticated;
