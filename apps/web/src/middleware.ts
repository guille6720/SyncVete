import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import type { Database } from '@sincvete/db';
import { APP_CANONICAL_HOST, APP_LEGACY_HOSTS } from '@sincvete/shared';
import { recoveryRedirectPath } from '@/lib/auth/recovery-redirect';

const PUBLIC_ROUTES = [
  '/',
  '/login',
  '/register',
  '/auth/callback',
  '/portal/activar',
  '/portal/instalar',
  '/portal/offline.html',
  '/check-in',
  '/interconsulta/responder',
  '/recuperar-contrasena',
  '/actualizar-contrasena',
  '/manifest.webmanifest',
  '/sw.js',
  '/manual',
  '/api/manual',
  '/api/version',
  '/api/billing/webhook',
  '/legal',
];

export async function middleware(request: NextRequest) {
  const hostname = request.nextUrl.hostname.toLowerCase();
  if ((APP_LEGACY_HOSTS as readonly string[]).includes(hostname)) {
    const url = request.nextUrl.clone();
    url.hostname = APP_CANONICAL_HOST;
    url.protocol = 'https:';
    url.port = '';
    return NextResponse.redirect(url, 308);
  }

  // Module renamed Propietarios → Tutores; keep old bookmarks working.
  if (
    request.nextUrl.pathname === '/propietarios' ||
    request.nextUrl.pathname.startsWith('/propietarios/')
  ) {
    const url = request.nextUrl.clone();
    url.pathname = request.nextUrl.pathname.replace(/^\/propietarios/, '/tutores');
    return NextResponse.redirect(url, 308);
  }

  let supabaseResponse = NextResponse.next({ request });

  // Redirects and 401s must not discard Supabase's refreshed/deleted cookies.
  // Copy only auth response state, not Next's internal middleware headers.
  function copyAuthResponseState(response: NextResponse) {
    for (const cookie of supabaseResponse.cookies.getAll()) {
      response.cookies.set(cookie);
    }
    for (const name of ['Cache-Control', 'Expires', 'Pragma']) {
      const value = supabaseResponse.headers.get(name);
      if (value !== null) response.headers.set(name, value);
    }
    return response;
  }

  function authRedirect(url: URL) {
    const response = copyAuthResponseState(NextResponse.redirect(url));
    response.headers.set('Cache-Control', 'private, no-store, max-age=0');
    return response;
  }

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(
          cookiesToSet: { name: string; value: string; options: CookieOptions }[],
          headersToSet
        ) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = copyAuthResponseState(NextResponse.next({ request }));
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
          for (const [name, value] of Object.entries(headersToSet ?? {})) {
            supabaseResponse.headers.set(name, value);
          }
          if (cookiesToSet.length > 0) {
            supabaseResponse.headers.set('Cache-Control', 'private, no-store, max-age=0');
          }
        },
      },
    }
  );

  // Keep getUser() (not getClaims-only): refreshes cookies and preserves
  // revocation semantics required for clinic session security.
  const authStarted = performance.now();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const authMs = performance.now() - authStarted;

  const { pathname } = request.nextUrl;

  const recoveryPath = recoveryRedirectPath(pathname, request.nextUrl.searchParams);
  if (recoveryPath) {
    const url = request.nextUrl.clone();
    url.pathname = recoveryPath;
    return authRedirect(url);
  }

  const isPublicRoute =
    PUBLIC_ROUTES.some(
      (route) => pathname === route || (route !== '/' && pathname.startsWith(`${route}/`))
    ) ||
    pathname.startsWith('/portal/manifest/') ||
    pathname === '/portal/manifest.webmanifest' ||
    pathname === '/portal/brand.webmanifest' ||
    pathname.startsWith('/portal/icon/') ||
    pathname.startsWith('/api/cron/');

  if (!user && !isPublicRoute) {
    if (pathname === '/api/historia-clinica/pdf') {
      return copyAuthResponseState(
        NextResponse.json(
          { error: 'Iniciá sesión para descargar la historia clínica' },
          { status: 401, headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
        )
      );
    }
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('redirectTo', pathname);
    return authRedirect(url);
  }

  if (user && (pathname === '/login' || pathname === '/register')) {
    const redirectTo = request.nextUrl.searchParams.get('redirectTo');
    const url = request.nextUrl.clone();
    if (redirectTo?.startsWith('/portal/activar')) {
      const parsed = new URL(redirectTo, request.nextUrl.origin);
      url.pathname = '/portal/activar';
      const token = parsed.searchParams.get('token');
      url.search = token ? `?token=${encodeURIComponent(token)}` : '';
      return authRedirect(url);
    }
    url.pathname = '/home';
    url.search = '';
    return authRedirect(url);
  }

  // Landing pública: no redirigir usuarios logueados fuera de /
  // (pueden entrar a la app desde el header /login → /home)

  if (process.env.VERCEL_ENV === 'preview' || process.env.SYNC_VETE_PERF_TIMING === '1') {
    supabaseResponse.headers.set(
      'Server-Timing',
      `mw-auth;desc="middleware getUser";dur=${authMs.toFixed(1)}`
    );
  }
  if (pathname.startsWith('/portal')) {
    supabaseResponse.headers.set('Referrer-Policy', 'no-referrer');
    supabaseResponse.headers.set('Cache-Control', 'private, no-store');
    supabaseResponse.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|icons/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
