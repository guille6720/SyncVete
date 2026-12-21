import {
  encodeAddonCheckoutReference,
  encodeCheckoutReference,
  encodeRecurringCheckoutReference,
  amountForInterval,
  type BillingInterval,
  type PlanPricing,
} from '@sincvete/shared';
import { appUrl } from '@/lib/billing/crypto';

export async function createMercadoPagoCheckoutUrl(params: {
  organizationId: string;
  organizationName: string;
  customerEmail: string | null;
  planKey: string;
  planName: string;
  interval: BillingInterval;
  pricing: PlanPricing;
  kind?: 'plan' | 'addon';
}): Promise<string> {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!token) throw new Error('Mercado Pago no está configurado');

  const amount = amountForInterval(params.pricing, params.interval);
  if (!amount) throw new Error('Este ítem no tiene precio configurado');

  const kind = params.kind ?? 'plan';
  const reference =
    kind === 'addon'
      ? encodeAddonCheckoutReference({
          organizationId: params.organizationId,
          addonKey: params.planKey,
          interval: params.interval,
        })
      : encodeCheckoutReference({
          organizationId: params.organizationId,
          planKey: params.planKey,
          interval: params.interval,
        });
  const back = `${appUrl()}/configuracion?tab=plan`;
  const titlePrefix = kind === 'addon' ? 'SyncVete extra' : 'SyncVete';

  const response = await fetch('https://api.mercadopago.com/checkout/preferences', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      items: [
        {
          title: `${titlePrefix} ${params.planName} (${params.interval === 'annual' ? 'anual' : 'mensual'})`,
          quantity: 1,
          currency_id: params.pricing.currency,
          unit_price: amount,
        },
      ],
      payer: params.customerEmail ? { email: params.customerEmail } : undefined,
      metadata: {
        organization_id: params.organizationId,
        kind,
        plan_key: kind === 'plan' ? params.planKey : undefined,
        addon_key: kind === 'addon' ? params.planKey : undefined,
        interval: params.interval,
      },
      external_reference: reference,
      back_urls: {
        success: `${back}&checkout=success`,
        failure: `${back}&checkout=cancel`,
        pending: `${back}&checkout=pending`,
      },
      auto_return: 'approved',
      notification_url: `${appUrl()}/api/billing/webhook/mercadopago`,
    }),
  });

  const json = (await response.json()) as {
    init_point?: string;
    sandbox_init_point?: string;
    message?: string;
  };
  const url = json.init_point || json.sandbox_init_point;
  if (!response.ok || !url) {
    throw new Error(json.message ?? 'No se pudo crear el checkout de Mercado Pago');
  }
  return url;
}

export async function fetchMercadoPagoPayment(paymentId: string): Promise<{
  id: string;
  status: string;
  externalReference: string | null;
  payerEmail: string | null;
  payerId: string | null;
} | null> {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!token) return null;
  const response = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  const json = (await response.json()) as {
    id?: number | string;
    status?: string;
    external_reference?: string;
    payer?: { email?: string; id?: number | string };
  };
  return {
    id: String(json.id ?? paymentId),
    status: json.status ?? '',
    externalReference: json.external_reference ?? null,
    payerEmail: json.payer?.email ?? null,
    payerId: json.payer?.id != null ? String(json.payer.id) : null,
  };
}

function mercadoPagoToken(): string {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!token) throw new Error('Mercado Pago no está configurado');
  return token;
}

/** Recurring monthly/annual plans with automatic debit (Mercado Pago preapproval). */
export function mercadoPagoRecurringEnabled(): boolean {
  return process.env.MERCADOPAGO_RECURRING?.trim().toLowerCase() !== 'false';
}

export async function createMercadoPagoPreapprovalUrl(params: {
  organizationId: string;
  customerEmail: string | null;
  planKey: string;
  planName: string;
  interval: BillingInterval;
  pricing: PlanPricing;
}): Promise<string> {
  const token = mercadoPagoToken();
  const amount = amountForInterval(params.pricing, params.interval);
  if (!amount) throw new Error('Este plan no tiene precio configurado');
  if (!params.customerEmail) {
    throw new Error('Necesitamos el email de tu cuenta para activar el débito automático');
  }

  const response = await fetch('https://api.mercadopago.com/preapproval', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      reason: `SyncVete ${params.planName} (${params.interval === 'annual' ? 'anual' : 'mensual'})`,
      external_reference: encodeRecurringCheckoutReference({
        organizationId: params.organizationId,
        planKey: params.planKey,
        interval: params.interval,
      }),
      payer_email: params.customerEmail,
      auto_recurring: {
        frequency: params.interval === 'annual' ? 12 : 1,
        frequency_type: 'months',
        transaction_amount: amount,
        currency_id: params.pricing.currency,
      },
      back_url: `${appUrl()}/configuracion?tab=plan&checkout=success`,
      notification_url: `${appUrl()}/api/billing/webhook/mercadopago`,
      status: 'pending',
    }),
  });

  const json = (await response.json()) as { init_point?: string; message?: string };
  if (!response.ok || !json.init_point) {
    throw new Error(json.message ?? 'No se pudo crear la suscripción de Mercado Pago');
  }
  return json.init_point;
}

export type MercadoPagoPreapproval = {
  id: string;
  status: string;
  externalReference: string | null;
  payerId: string | null;
  payerEmail: string | null;
  lastModified: string | null;
};

export async function fetchMercadoPagoPreapproval(
  preapprovalId: string
): Promise<MercadoPagoPreapproval | null> {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!token) return null;
  const response = await fetch(
    `https://api.mercadopago.com/preapproval/${encodeURIComponent(preapprovalId)}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!response.ok) return null;
  const json = (await response.json()) as {
    id?: string;
    status?: string;
    external_reference?: string;
    payer_id?: number | string;
    payer_email?: string;
    last_modified?: string;
  };
  return {
    id: String(json.id ?? preapprovalId),
    status: json.status ?? '',
    externalReference: json.external_reference ?? null,
    payerId: json.payer_id != null ? String(json.payer_id) : null,
    payerEmail: json.payer_email || null,
    lastModified: json.last_modified ?? null,
  };
}

export type MercadoPagoAuthorizedPayment = {
  id: string;
  preapprovalId: string | null;
  status: string;
  paymentId: string | null;
  paymentStatus: string | null;
};

export async function fetchMercadoPagoAuthorizedPayment(
  authorizedPaymentId: string
): Promise<MercadoPagoAuthorizedPayment | null> {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!token) return null;
  const response = await fetch(
    `https://api.mercadopago.com/authorized_payments/${encodeURIComponent(authorizedPaymentId)}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!response.ok) return null;
  const json = (await response.json()) as {
    id?: number | string;
    preapproval_id?: string;
    status?: string;
    payment?: { id?: number | string; status?: string };
  };
  return {
    id: String(json.id ?? authorizedPaymentId),
    preapprovalId: json.preapproval_id ?? null,
    status: json.status ?? '',
    paymentId: json.payment?.id != null ? String(json.payment.id) : null,
    paymentStatus: json.payment?.status ?? null,
  };
}

export async function cancelMercadoPagoPreapproval(preapprovalId: string): Promise<void> {
  const token = mercadoPagoToken();
  const response = await fetch(
    `https://api.mercadopago.com/preapproval/${encodeURIComponent(preapprovalId)}`,
    {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'cancelled' }),
    }
  );
  if (!response.ok) {
    const json = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(json.message ?? 'No se pudo cancelar la suscripción de Mercado Pago');
  }
}
