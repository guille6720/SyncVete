import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  feature: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  is: vi.fn(),
  limit: vi.fn(),
}));

vi.mock('@/actions/auth', () => ({ getSessionContext: mocks.session }));
vi.mock('@/lib/supabase/server', () => ({
  createServerClient: async () => ({ from: mocks.from }),
}));
vi.mock('@/lib/permissions', () => ({
  PermissionError: class extends Error {},
  canPermissionAndFeature: vi.fn(),
  requirePermissionAndFeature: vi.fn(),
}));
vi.mock('@/lib/entitlements', () => ({
  FEATURES: { PROFESSIONALS_SETTLEMENTS: 'professionals.settlements' },
  planRestrictionResult: () => null,
  canUseFeature: mocks.feature,
  assertWithinLimit: vi.fn(),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { getProfessionalForCurrentUser, hasLinkedProfessionalProfile } from './professionals';

const session = { userId: 'user-a', organizationId: 'clinic-a', kind: 'staff' };
const linked = { id: 'professional-a', user_id: 'user-a', organization_id: 'clinic-a' };

describe('professional link on clinic entry', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.session.mockResolvedValue(session);
    mocks.feature.mockResolvedValue(true);
    const query = { select: mocks.select, eq: mocks.eq, is: mocks.is, limit: mocks.limit };
    mocks.from.mockReturnValue(query);
    mocks.select.mockReturnValue(query);
    mocks.eq.mockReturnValue(query);
    mocks.is.mockReturnValue(query);
    mocks.limit.mockResolvedValue({ data: [], error: null });
  });

  it('uses the authenticated organization and user, excluding inactive and deleted rows', async () => {
    mocks.limit.mockResolvedValue({ data: [linked], error: null });
    expect(await getProfessionalForCurrentUser()).toMatchObject(linked);
    expect(mocks.eq.mock.calls).toEqual([
      ['organization_id', 'clinic-a'],
      ['user_id', 'user-a'],
      ['is_active', true],
    ]);
    expect(mocks.is).toHaveBeenCalledWith('deleted_at', null);
    expect(mocks.limit).toHaveBeenCalledWith(2);
  });

  it('permits normal entry when no personal professional profile exists', async () => {
    expect(await getProfessionalForCurrentUser()).toBeNull();
    expect(await hasLinkedProfessionalProfile()).toBe(false);
  });

  it('does not choose arbitrary settlement identity or throw when two active records exist', async () => {
    mocks.limit.mockResolvedValue({
      data: [linked, { ...linked, id: 'professional-b' }],
      error: null,
    });
    expect(await getProfessionalForCurrentUser()).toBeNull();
    expect(await hasLinkedProfessionalProfile()).toBe(false);
  });

  it('keeps authorization strict if the database fails but the optional navigation does not crash', async () => {
    const error = { code: 'XX000', message: 'database error' };
    mocks.limit.mockResolvedValue({ data: null, error });
    await expect(getProfessionalForCurrentUser()).rejects.toEqual(error);
    expect(await hasLinkedProfessionalProfile()).toBe(false);
  });

  it.each([null, { ...session, kind: 'portal' }])(
    'does not query professional links without a staff session',
    async (value) => {
      mocks.session.mockResolvedValue(value);
      expect(await hasLinkedProfessionalProfile()).toBe(false);
      expect(mocks.from).not.toHaveBeenCalled();
    }
  );

  it('does not query when the plan excludes professional settlements', async () => {
    mocks.feature.mockResolvedValue(false);
    expect(await hasLinkedProfessionalProfile()).toBe(false);
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
