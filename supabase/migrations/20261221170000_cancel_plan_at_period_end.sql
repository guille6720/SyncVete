-- Cancelling a paid plan keeps access until the end of the period already paid.
-- The subscription stays active with metadata.cancel_at_period_end = true and
-- expire_due_subscriptions() expires it when ends_at passes. Trials and plans
-- without a future ends_at are still cancelled immediately.

CREATE OR REPLACE FUNCTION public.billing_cancel_own_subscription()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_org UUID;
  v_plan_key TEXT;
  v_id UUID;
  v_status public.subscription_status;
  v_ends TIMESTAMPTZ;
  v_now TIMESTAMPTZ := timezone('utc', now());
BEGIN
  IF NOT public.has_permission('org:manage') THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  v_org := public.get_user_organization_id();
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  SELECT s.id, s.status, s.ends_at, p.key
  INTO v_id, v_status, v_ends, v_plan_key
  FROM public.organization_subscriptions s
  JOIN public.plans p ON p.id = s.plan_id
  WHERE s.organization_id = v_org
    AND s.status IN ('trialing', 'active', 'past_due')
    AND s.cancelled_at IS NULL
  ORDER BY s.created_at DESC
  LIMIT 1;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'no active subscription';
  END IF;

  IF v_plan_key = 'legacy' THEN
    RAISE EXCEPTION 'legacy plans cannot be self-cancelled';
  END IF;

  IF v_status IN ('active', 'past_due') AND v_ends IS NOT NULL AND v_ends > v_now THEN
    UPDATE public.organization_subscriptions
    SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
      'cancel_at_period_end', true,
      'cancel_requested_at', v_now,
      'status_source', 'clinic_self_cancel_at_period_end'
    )
    WHERE id = v_id;

    RETURN jsonb_build_object(
      'subscription_id', v_id,
      'previous_status', v_status,
      'status', v_status,
      'cancel_at_period_end', true,
      'ends_at', v_ends
    );
  END IF;

  UPDATE public.organization_subscriptions
  SET
    status = 'cancelled',
    cancelled_at = v_now,
    ends_at = COALESCE(ends_at, v_now),
    metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
      'status_source', 'clinic_self_cancel',
      'cancelled_at', v_now
    )
  WHERE id = v_id;

  RETURN jsonb_build_object(
    'subscription_id', v_id,
    'previous_status', v_status,
    'status', 'cancelled',
    'cancel_at_period_end', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.billing_cancel_own_subscription() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.billing_cancel_own_subscription() TO authenticated;

COMMENT ON FUNCTION public.billing_cancel_own_subscription() IS
  'Clinic self-cancel. Paid plans keep access until ends_at (metadata.cancel_at_period_end); trials end now. Never legacy.';
