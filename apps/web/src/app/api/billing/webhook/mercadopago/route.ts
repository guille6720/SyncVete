import { NextResponse } from 'next/server';
import {
  parseAddonCheckoutReference,
  parseCheckoutReference,
  parseRecurringCheckoutReference,
} from '@sincvete/shared';
import { claimBillingEvent, finishBillingEvent } from '@/lib/billing/apply';
import {
  dispatchMercadoPagoAuthorizedPayment,
  dispatchMercadoPagoPayment,
  dispatchMercadoPagoPreapproval,
  mercadoPagoSubscriptionResourceForTopic,
} from '@/lib/billing/dispatch';
import { verifyMercadoPagoSignature } from '@/lib/billing/crypto';
import {
  fetchMercadoPagoAuthorizedPayment,
  fetchMercadoPagoPayment,
  fetchMercadoPagoPreapproval,
} from '@/lib/billing/mercadopago';

export const dynamic = 'force-dynamic';

function firstParam(value: string | null): string | null {
  return value && value.trim() ? value.trim() : null;
}

export async function POST(request: Request) {
  return handleMercadoPagoWebhook(request);
}

export async function GET(request: Request) {
  return handleMercadoPagoWebhook(request);
}

async function handleMercadoPagoWebhook(request: Request) {
  if (!process.env.MERCADOPAGO_ACCESS_TOKEN) {
    return NextResponse.json({ error: 'Mercado Pago no configurado' }, { status: 503 });
  }

  const url = new URL(request.url);
  let body: Record<string, unknown> = {};
  if (request.method === 'POST') {
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }
  }

  const type = String(body.type ?? body.topic ?? url.searchParams.get('topic') ?? '');
  const data =
    body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : {};
  const paymentId =
    firstParam(String(data.id ?? '')) ||
    firstParam(url.searchParams.get('data.id')) ||
    firstParam(url.searchParams.get('id'));

  const subscriptionResource = mercadoPagoSubscriptionResourceForTopic(type);
  if (!paymentId || (!subscriptionResource && type && !type.includes('payment'))) {
    return NextResponse.json({ ok: true, skipped: true });
  }

  const secret = process.env.MERCADOPAGO_WEBHOOK_SECRET;
  if (secret) {
    const signatureHeader = request.headers.get('x-signature');
    const parts = Object.fromEntries(
      (signatureHeader ?? '').split(',').map((item) => {
        const [key, ...rest] = item.split('=');
        return [key.trim(), rest.join('=')];
      })
    );
    const valid = verifyMercadoPagoSignature({
      dataId: paymentId,
      requestId: request.headers.get('x-request-id'),
      ts: parts.ts ?? null,
      headerSignature: parts.v1 ?? null,
      secret,
    });
    if (!valid) {
      return NextResponse.json({ error: 'firma inválida' }, { status: 400 });
    }
  }

  if (subscriptionResource) {
    return handleSubscriptionNotification({ resource: subscriptionResource, id: paymentId, type });
  }

  const payment = await fetchMercadoPagoPayment(paymentId);
  if (!payment) {
    return NextResponse.json({ error: 'pago no encontrado' }, { status: 404 });
  }

  const addonRef = parseAddonCheckoutReference(payment.externalReference);
  const planRef = addonRef ? null : parseCheckoutReference(payment.externalReference);
  const organizationId = addonRef?.organizationId ?? planRef?.organizationId ?? null;

  const recorded = await claimBillingEvent({
    provider: 'mercadopago',
    eventId: `payment:${payment.id}:${payment.status}`,
    eventType: type || 'payment',
    organizationId,
    payload: { paymentId, status: payment.status, type },
  });
  if (recorded.alreadyApplied) {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  try {
    await dispatchMercadoPagoPayment({ payment });
    await finishBillingEvent(recorded.id);
  } catch (error) {
    console.error('[mercadopago webhook]', error);
    return NextResponse.json({ error: 'no se pudo aplicar el pago' }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

async function handleSubscriptionNotification(params: {
  resource: 'preapproval' | 'authorized_payment';
  id: string;
  type: string;
}) {
  let eventId: string;
  let organizationId: string | null = null;
  let apply: () => Promise<void>;

  if (params.resource === 'preapproval') {
    const preapproval = await fetchMercadoPagoPreapproval(params.id);
    if (!preapproval) {
      return NextResponse.json({ error: 'suscripción no encontrada' }, { status: 404 });
    }
    organizationId =
      parseRecurringCheckoutReference(preapproval.externalReference)?.organizationId ?? null;
    eventId = `preapproval:${preapproval.id}:${preapproval.status}:${preapproval.lastModified ?? ''}`;
    apply = () => dispatchMercadoPagoPreapproval({ preapproval });
  } else {
    const authorizedPayment = await fetchMercadoPagoAuthorizedPayment(params.id);
    if (!authorizedPayment) {
      return NextResponse.json({ error: 'cobro no encontrado' }, { status: 404 });
    }
    eventId = `authorized_payment:${authorizedPayment.id}:${authorizedPayment.status}:${authorizedPayment.paymentStatus ?? ''}`;
    apply = () => dispatchMercadoPagoAuthorizedPayment({ authorizedPayment });
  }

  const recorded = await claimBillingEvent({
    provider: 'mercadopago',
    eventId,
    eventType: params.type || params.resource,
    organizationId,
    payload: { resource: params.resource, resourceId: params.id, type: params.type },
  });
  if (recorded.alreadyApplied) {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  try {
    await apply();
    await finishBillingEvent(recorded.id);
  } catch (error) {
    console.error('[mercadopago webhook]', error);
    return NextResponse.json({ error: 'no se pudo aplicar la suscripción' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
