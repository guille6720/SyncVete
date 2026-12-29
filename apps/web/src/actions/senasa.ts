'use server';

import { revalidatePath } from 'next/cache';
import {
  SENASA_BOARD_DAYS,
  SENASA_MODES,
  formatSenasaSummary,
  senasaMissing,
  type ActionResult,
  type SenasaMode,
  type SenasaPrescriptionData,
} from '@sincvete/shared';
import { getPrescription } from '@/actions/pharmacy';
import { revalidatePrescription } from '@/lib/cache-revalidate';
import { FEATURES, planRestrictionResult } from '@/lib/entitlements';
import { PermissionError, requirePermissionAndFeature } from '@/lib/permissions';
import { createServerClient } from '@/lib/supabase/server';

export interface SenasaBoardPrescription {
  id: string;
  number: string | null;
  date: string;
  patientName: string;
  ownerName: string;
  mode: SenasaMode | null;
  missing: number;
  inHistory: boolean;
}

export interface SenasaBoardMovement {
  id: string;
  productId: string;
  productName: string;
  type: 'descarte' | 'ajuste';
  before: number;
  after: number;
  lot: string | null;
  reason: string | null;
  createdAt: string;
}

function failure(error: unknown, fallback: string): ActionResult {
  const planError = planRestrictionResult<void>(error);
  if (planError) return planError;
  if (error instanceof PermissionError) return { success: false, error: error.message };
  // Errores de negocio de las RPC (RAISE EXCEPTION) llegan con código P0001.
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P0001') {
    return { success: false, error: String((error as { message?: string }).message) };
  }
  console.error(error);
  return { success: false, error: fallback };
}

export async function getPrescriptionSenasa(id: string): Promise<SenasaPrescriptionData | null> {
  await requirePermissionAndFeature('clinical:read', FEATURES.PHARMACY);
  const data = await getPrescription(id);
  if (!data) return null;
  const { prescription, items } = data;
  const supabase = await createServerClient();
  const [{ data: owner }, { data: patient }, { data: entry }] = await Promise.all([
    supabase
      .from('owners')
      .select('full_name, document_type, document_number')
      .eq('id', prescription.owner_id)
      .single(),
    supabase
      .from('patients')
      .select('name, species, breed, birth_date')
      .eq('id', prescription.patient_id)
      .single(),
    prescription.clinical_entry_id
      ? supabase
          .from('clinical_entries')
          .select('id')
          .eq('id', prescription.clinical_entry_id)
          .is('deleted_at', null)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (!owner || !patient) return null;

  return {
    status: prescription.status,
    mode: prescription.senasa_mode ?? null,
    number: prescription.number,
    inHistory: Boolean(entry),
    owner: {
      fullName: owner.full_name,
      documentType: owner.document_type,
      documentNumber: owner.document_number,
    },
    patient: {
      name: patient.name,
      species: patient.species,
      breed: patient.breed,
      birthDate: patient.birth_date,
    },
    items,
  };
}

export async function savePrescriptionSenasa(
  id: string,
  mode: SenasaMode,
  items: Array<{
    id: string;
    presentation: string;
    duration: string;
    lot_number: string;
    expires_at: string;
  }>
): Promise<ActionResult> {
  try {
    await requirePermissionAndFeature('clinical:write', FEATURES.PHARMACY);
    if (!SENASA_MODES.includes(mode)) {
      return { success: false, error: 'Elegí cómo se usó el producto' };
    }
    const supabase = await createServerClient();
    const { error } = await supabase.rpc('save_prescription_senasa', {
      p_prescription_id: id,
      p_mode: mode,
      p_items: items,
    });
    if (error) throw error;
    revalidatePrescription(id);
    revalidatePath('/farmacia/senasa');
    return { success: true };
  } catch (error) {
    return failure(error, 'No se pudieron guardar los datos');
  }
}

export async function registerPrescriptionInHistory(id: string): Promise<ActionResult> {
  try {
    await requirePermissionAndFeature('clinical:write', FEATURES.PHARMACY);
    const [data, current] = await Promise.all([getPrescriptionSenasa(id), getPrescription(id)]);
    if (!data || !current) return { success: false, error: 'Receta no encontrada' };
    if (senasaMissing(data).length > 0) {
      return { success: false, error: 'Completá los datos que faltan antes de pasar a la ficha' };
    }
    const supabase = await createServerClient();
    const { error } = await supabase.rpc('register_prescription_in_history', {
      p_prescription_id: id,
      p_detail: formatSenasaSummary(data, new Date(current.prescription.prescribed_at)),
    });
    if (error) throw error;
    revalidatePrescription(id, current.prescription.patient_id);
    revalidatePath('/farmacia/senasa');
    return { success: true };
  } catch (error) {
    return failure(error, 'No se pudo registrar en la ficha');
  }
}

export async function setPrescriptionSenasaDeclared(
  id: string,
  declared: boolean,
  cuve?: string
): Promise<ActionResult> {
  try {
    await requirePermissionAndFeature('clinical:write', FEATURES.PHARMACY);
    if (declared) {
      const data = await getPrescriptionSenasa(id);
      if (!data) return { success: false, error: 'Receta no encontrada' };
      if (senasaMissing(data).length > 0) {
        return { success: false, error: 'Todavía faltan datos obligatorios' };
      }
      if (data.mode === 'botiquin' && !data.inHistory) {
        return { success: false, error: 'Falta registrar la entrega en la ficha clínica' };
      }
    }
    const supabase = await createServerClient();
    const { error } = await supabase.rpc('set_prescription_senasa_declared', {
      p_prescription_id: id,
      p_declared: declared,
      p_cuve: cuve?.trim() || null,
    });
    if (error) throw error;
    revalidatePrescription(id);
    revalidatePath('/farmacia/senasa');
    return { success: true };
  } catch (error) {
    return failure(error, 'No se pudo actualizar la declaración');
  }
}

export async function setMovementSenasaDeclared(
  id: string,
  declared: boolean
): Promise<ActionResult> {
  try {
    await requirePermissionAndFeature('inventory:write', FEATURES.PHARMACY);
    const supabase = await createServerClient();
    const { error } = await supabase.rpc('set_inventory_movement_senasa_declared', {
      p_movement_id: id,
      p_declared: declared,
    });
    if (error) throw error;
    revalidatePath('/farmacia/senasa');
    return { success: true };
  } catch (error) {
    return failure(error, 'No se pudo actualizar el movimiento');
  }
}

/** Pendientes de los últimos SENASA_BOARD_DAYS días en la sucursal activa. */
export async function getSenasaBoard(): Promise<{
  prescriptions: SenasaBoardPrescription[];
  movements: SenasaBoardMovement[];
}> {
  const session = await requirePermissionAndFeature('clinical:read', FEATURES.PHARMACY);
  const supabase = await createServerClient();
  const since = new Date(Date.now() - SENASA_BOARD_DAYS * 86_400_000).toISOString();

  let rxQuery = supabase
    .from('prescriptions')
    .select(
      'id, number, status, prescribed_at, dispensed_at, senasa_mode, clinical_entry_id, owner_id, patient_id'
    )
    .is('deleted_at', null)
    .is('senasa_declared_at', null)
    .gte('prescribed_at', since)
    .or('status.eq.dispensada,and(status.eq.activa,senasa_mode.eq.rve)')
    .or('senasa_mode.is.null,senasa_mode.neq.no_aplica')
    .order('prescribed_at', { ascending: true })
    .limit(100);
  if (session.branchId) rxQuery = rxQuery.eq('branch_id', session.branchId);

  const canInventory = session.permissions.includes('inventory:read');
  let movementQuery = supabase
    .from('inventory_movements')
    .select(
      'id, product_id, movement_type, quantity_before, quantity_after, lot_number, reason, created_at'
    )
    .is('deleted_at', null)
    .is('senasa_declared_at', null)
    .in('movement_type', ['descarte', 'ajuste'])
    .gte('created_at', since)
    .order('created_at', { ascending: true })
    .limit(200);
  if (session.branchId) movementQuery = movementQuery.eq('branch_id', session.branchId);

  const [rx, moves] = await Promise.all([
    rxQuery,
    canInventory ? movementQuery : Promise.resolve({ data: [], error: null }),
  ]);
  if (rx.error) throw rx.error;
  if (moves.error) throw moves.error;

  const rows = rx.data ?? [];
  const moveRows = moves.data ?? [];
  const unique = (values: Array<string | null>) => [
    ...new Set(values.filter((value): value is string => Boolean(value))),
  ];
  const entryIds = unique(rows.map((row) => row.clinical_entry_id));

  const [owners, patients, items, entries, products] = await Promise.all([
    supabase
      .from('owners')
      .select('id, full_name, document_type, document_number')
      .in('id', unique(rows.map((row) => row.owner_id))),
    supabase
      .from('patients')
      .select('id, name, species, breed, birth_date')
      .in('id', unique(rows.map((row) => row.patient_id))),
    supabase
      .from('prescription_items')
      .select(
        'prescription_id, medication_name, dose, frequency, duration, route, quantity, inventory_product_id'
      )
      .in(
        'prescription_id',
        rows.map((row) => row.id)
      )
      .is('deleted_at', null),
    supabase.from('clinical_entries').select('id').in('id', entryIds).is('deleted_at', null),
    supabase
      .from('inventory_products')
      .select('id, name, category')
      .in('id', unique(moveRows.map((row) => row.product_id)))
      .in('category', ['medicamento', 'vacuna']),
  ]);
  for (const result of [owners, patients, items, entries, products]) {
    if (result.error) throw result.error;
  }

  const ownerById = new Map((owners.data ?? []).map((row) => [row.id, row]));
  const patientById = new Map((patients.data ?? []).map((row) => [row.id, row]));
  const productById = new Map((products.data ?? []).map((row) => [row.id, row]));
  const liveEntries = new Set((entries.data ?? []).map((row) => row.id));

  return {
    prescriptions: rows.map((row) => {
      const owner = ownerById.get(row.owner_id);
      const patient = patientById.get(row.patient_id);
      const inHistory = Boolean(row.clinical_entry_id && liveEntries.has(row.clinical_entry_id));
      return {
        id: row.id,
        number: row.number,
        date: row.dispensed_at ?? row.prescribed_at,
        patientName: patient?.name ?? 'Paciente',
        ownerName: owner?.full_name ?? 'Tutor',
        mode: row.senasa_mode,
        inHistory,
        missing: senasaMissing({
          status: row.status,
          mode: row.senasa_mode,
          number: row.number,
          inHistory,
          owner: {
            fullName: owner?.full_name ?? null,
            documentType: owner?.document_type ?? null,
            documentNumber: owner?.document_number ?? null,
          },
          patient: {
            name: patient?.name ?? null,
            species: patient?.species ?? null,
            breed: patient?.breed ?? null,
            birthDate: patient?.birth_date ?? null,
          },
          items: (items.data ?? []).filter((item) => item.prescription_id === row.id),
        }).length,
      };
    }),
    movements: moveRows.flatMap((row) => {
      const product = productById.get(row.product_id);
      if (!product) return [];
      return [
        {
          id: row.id,
          productId: row.product_id,
          productName: product.name,
          type: row.movement_type as 'descarte' | 'ajuste',
          before: Number(row.quantity_before),
          after: Number(row.quantity_after),
          lot: row.lot_number,
          reason: row.reason,
          createdAt: row.created_at,
        },
      ];
    }),
  };
}
