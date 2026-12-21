import { beforeEach, describe, expect, it, vi } from 'vitest';

const apply = vi.hoisted(() => ({
  applyPaidAddon: vi.fn(),
  applyPaidPlan: vi.fn(),
  attachMercadoPagoPreapproval: vi.fn(),
  attachPaidGrantProviderIds: vi.fn(),
  cancelPlanAtPeriodEnd: vi.fn(),
  extendPaidPlanPeriod: vi.fn(),
  findOrganizationIdByStripeCustomer: vi.fn(),
  finishBillingEvent: vi.fn(),
  getCurrentMercadoPagoPreapprovalId: vi.fn(),
  lookupPaidGrantFromProviderIds: vi.fn(),
  releaseCheckoutIntents: vi.fn(),
  reversePaidGrant: vi.fn(),
  setPaidSubscriptionStatus: vi.fn(),
  upsertBillingCustomer: vi.fn(),
}));
const mp = vi.hoisted(() => ({
  cancelMercadoPagoPreapproval: vi.fn(),
  fetchMercadoPagoAuthorizedPayment: vi.fn(),
  fetchMercadoPagoPayment: vi.fn(),
  fetchMercadoPagoPreapproval: vi.fn(),
}));

vi.mock('@/lib/billing/apply', () => apply);
vi.mock('@/lib/billing/mercadopago', () => mp);

import {
  dispatchMercadoPagoAuthorizedPayment,
  dispatchMercadoPagoPayment,
  dispatchMercadoPagoPreapproval,
  mercadoPagoSubscriptionResourceForTopic,
} from './dispatch';

const ORG = '11111111-1111-4111-8111-111111111111';
const REF = `${ORG}:pro:monthly:recurring`;

function preapproval(
  overrides: Partial<{ id: string; status: string; externalReference: string | null }> = {}
) {
  return {
    id: 'pre_new',
    status: 'authorized',
    externalReference: REF,
    payerId: '99',
    payerEmail: 'clinica@example.com',
    lastModified: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('mercadoPagoSubscriptionResourceForTopic', () => {
  it('maps subscription topics and ignores one-time payments', () => {
    expect(mercadoPagoSubscriptionResourceForTopic('subscription_preapproval')).toBe('preapproval');
    expect(mercadoPagoSubscriptionResourceForTopic('subscription_authorized_payment')).toBe(
      'authorized_payment'
    );
    expect(mercadoPagoSubscriptionResourceForTopic('subscription_preapproval_plan')).toBeNull();
    expect(mercadoPagoSubscriptionResourceForTopic('payment')).toBeNull();
  });
});

describe('dispatchMercadoPagoPreapproval', () => {
  it('activates the plan on first authorization and remembers the preapproval', async () => {
    apply.getCurrentMercadoPagoPreapprovalId.mockResolvedValue(null);
    await dispatchMercadoPagoPreapproval({ preapproval: preapproval() });
    expect(apply.applyPaidPlan).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: ORG,
        planKey: 'pro',
        externalId: 'pre_new',
        interval: 'monthly',
      })
    );
    expect(apply.attachMercadoPagoPreapproval).toHaveBeenCalledWith({
      organizationId: ORG,
      preapprovalId: 'pre_new',
    });
    expect(mp.cancelMercadoPagoPreapproval).not.toHaveBeenCalled();
  });

  it('cancels the previous subscription on plan change', async () => {
    apply.getCurrentMercadoPagoPreapprovalId.mockResolvedValue('pre_old');
    await dispatchMercadoPagoPreapproval({ preapproval: preapproval() });
    expect(apply.applyPaidPlan).toHaveBeenCalled();
    expect(mp.cancelMercadoPagoPreapproval).toHaveBeenCalledWith('pre_old');
  });

  it('ignores cancellation of a subscription that no longer pays the plan', async () => {
    apply.getCurrentMercadoPagoPreapprovalId.mockResolvedValue('pre_new');
    await dispatchMercadoPagoPreapproval({
      preapproval: preapproval({ id: 'pre_old', status: 'cancelled' }),
    });
    expect(apply.setPaidSubscriptionStatus).not.toHaveBeenCalled();
    expect(apply.cancelPlanAtPeriodEnd).not.toHaveBeenCalled();
  });

  it('keeps the paid period when the current subscription is cancelled', async () => {
    apply.getCurrentMercadoPagoPreapprovalId.mockResolvedValue('pre_new');
    await dispatchMercadoPagoPreapproval({ preapproval: preapproval({ status: 'cancelled' }) });
    expect(apply.cancelPlanAtPeriodEnd).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: ORG, provider: 'mercadopago' })
    );
    expect(apply.setPaidSubscriptionStatus).not.toHaveBeenCalled();
  });

  it('ignores preapprovals not created by SyncVete', async () => {
    await dispatchMercadoPagoPreapproval({
      preapproval: preapproval({ externalReference: 'otra-cosa' }),
    });
    expect(apply.getCurrentMercadoPagoPreapprovalId).not.toHaveBeenCalled();
    expect(apply.applyPaidPlan).not.toHaveBeenCalled();
  });
});

describe('dispatchMercadoPagoAuthorizedPayment', () => {
  const charge = (paymentStatus: string, status = 'processed') => ({
    id: '7001',
    preapprovalId: 'pre_new',
    status,
    paymentId: '555',
    paymentStatus,
  });

  it('extends the period when a monthly charge is approved', async () => {
    mp.fetchMercadoPagoPreapproval.mockResolvedValue(preapproval());
    apply.getCurrentMercadoPagoPreapprovalId.mockResolvedValue('pre_new');
    await dispatchMercadoPagoAuthorizedPayment({ authorizedPayment: charge('approved') });
    expect(apply.extendPaidPlanPeriod).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: ORG, interval: 'monthly', provider: 'mercadopago' })
    );
  });

  it('marks the plan past due when a charge is rejected', async () => {
    mp.fetchMercadoPagoPreapproval.mockResolvedValue(preapproval());
    apply.getCurrentMercadoPagoPreapprovalId.mockResolvedValue('pre_new');
    await dispatchMercadoPagoAuthorizedPayment({
      authorizedPayment: charge('rejected', 'recycling'),
    });
    expect(apply.setPaidSubscriptionStatus).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: ORG, status: 'past_due' })
    );
    expect(apply.extendPaidPlanPeriod).not.toHaveBeenCalled();
  });

  it('activates the plan if the first charge arrives before the authorization', async () => {
    mp.fetchMercadoPagoPreapproval.mockResolvedValue(preapproval());
    apply.getCurrentMercadoPagoPreapprovalId.mockResolvedValue(null);
    await dispatchMercadoPagoAuthorizedPayment({ authorizedPayment: charge('approved') });
    expect(apply.applyPaidPlan).toHaveBeenCalled();
    expect(apply.extendPaidPlanPeriod).not.toHaveBeenCalled();
  });
});

describe('dispatchMercadoPagoPayment', () => {
  it('skips charges that belong to a recurring subscription', async () => {
    await dispatchMercadoPagoPayment({
      payment: {
        id: '555',
        status: 'approved',
        externalReference: REF,
        payerEmail: null,
        payerId: null,
      },
    });
    expect(apply.applyPaidPlan).not.toHaveBeenCalled();
  });
});
