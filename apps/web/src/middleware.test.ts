import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({ getUser: vi.fn() }));
vi.mock('@supabase/ssr', () => ({
  createServerClient: (
    _url: string,
    _key: string,
    opts: { cookies: { setAll: (cookies: unknown[], headers: Record<string, string>) => void } }
  ) => ({
    auth: { getUser: () => mocks.getUser(opts.cookies.setAll) },
  }),
}));
vi.mock('@sincvete/shared', () => ({
  APP_CANONICAL_HOST: 'syncvete.opusorg.com',
  APP_LEGACY_HOSTS: [],
}));

import { middleware } from './middleware';

const origin = 'https://sync-vete-staging.vercel.app';
const cookieName = 'sb-test-auth-token';
const cacheHeaders = { 'Cache-Control': 'private, no-store', Expires: '0', Pragma: 'no-cache' };
describe('authentication cookie propagation', () => {
  beforeEach(() => vi.resetAllMocks());

  it('preserves removal of an invalid refresh token on the protected-route login redirect', async () => {
    mocks.getUser.mockImplementation((setAll) => {
      setAll([{ name: cookieName, value: '', options: { path: '/', maxAge: 0 } }], cacheHeaders);
      return { data: { user: null }, error: { code: 'refresh_token_not_found' } };
    });
    const response = await middleware(
      new NextRequest(origin + '/dashboard', {
        headers: { cookie: cookieName + '=obsolete' },
      })
    );
    expect(response.headers.get('location')).toBe(origin + '/login?redirectTo=%2Fdashboard');
    expect(response.cookies.get(cookieName)).toMatchObject({ value: '', maxAge: 0, path: '/' });
    expect(response.headers.get('cache-control')).toContain('no-store');
  });

  it('keeps new cookies when an authenticated login redirects to home', async () => {
    mocks.getUser.mockImplementation((setAll) => {
      setAll(
        [{ name: cookieName, value: 'new', options: { path: '/', secure: true } }],
        cacheHeaders
      );
      return { data: { user: { id: 'user' } } };
    });
    const response = await middleware(new NextRequest(origin + '/login'));
    expect(response.headers.get('location')).toBe(origin + '/home');
    expect(response.cookies.get(cookieName)).toMatchObject({ value: 'new', secure: true });
    expect(response.headers.get('cache-control')).toContain('no-store');
  });

  it('preserves earlier auth cookie writes and headers across repeated updates', async () => {
    mocks.getUser.mockImplementation((setAll) => {
      setAll([{ name: cookieName + '.0', value: 'part0', options: { path: '/' } }], cacheHeaders);
      setAll([{ name: cookieName + '.1', value: 'part1', options: { path: '/' } }], {});
      return { data: { user: { id: 'user' } } };
    });
    const response = await middleware(new NextRequest(origin + '/dashboard'));
    expect(response.cookies.get(cookieName + '.0')?.value).toBe('part0');
    expect(response.cookies.get(cookieName + '.1')?.value).toBe('part1');
    expect(response.headers.get('pragma')).toBe('no-cache');
    expect(response.headers.get('cache-control')).toContain('no-store');
  });

  it('preserves recovery query and auth cookie cleanup in the recovery redirect', async () => {
    mocks.getUser.mockImplementation((setAll) => {
      setAll([{ name: cookieName, value: '', options: { path: '/', maxAge: 0 } }], cacheHeaders);
      return { data: { user: null } };
    });
    const response = await middleware(new NextRequest(origin + '/?type=recovery&token_hash=test'));
    expect(response.headers.get('location')).toBe(
      origin + '/actualizar-contrasena?type=recovery&token_hash=test'
    );
    expect(response.cookies.get(cookieName)?.maxAge).toBe(0);
  });

  it('keeps protected PDF endpoint at 401 with cookie cleanup', async () => {
    mocks.getUser.mockImplementation((setAll) => {
      setAll([{ name: cookieName, value: '', options: { path: '/', maxAge: 0 } }], cacheHeaders);
      return { data: { user: null } };
    });
    const response = await middleware(new NextRequest(origin + '/api/historia-clinica/pdf'));
    expect(response.status).toBe(401);
    expect(response.cookies.get(cookieName)?.maxAge).toBe(0);
    expect(response.headers.get('cache-control')).toContain('no-store');
  });
});
