/**
 * Medición del sitio público con Google Analytics 4 y el píxel de Meta.
 *
 * - No carga nada hasta que la persona acepta en el aviso (cookie compartida entre los subdominios de opusorg.com).
 * - Solo mide las páginas de PUBLIC_PAGES: la app y el portal de tutores quedan afuera.
 * - Sin identificadores configurados queda apagada y no se muestra el aviso.
 * - Los identificadores son públicos (se ven en el navegador): no son claves.
 */

export type ConsentChoice = 'si' | 'no';
export type MeasurementEvent = 'contacto_whatsapp' | 'contacto_email' | 'alta_prueba';

export const CONSENT_COOKIE = 'opusorg_medicion';
/** Pide volver a mostrar el aviso, por ejemplo desde el pie de página. */
export const OPEN_CONSENT_EVENT = 'opusorg:medicion';

/** Avisa que la elección cambió. */
export const CONSENT_CHANGED_EVENT = 'opusorg:medicion-cambio';

const CONSENT_DAYS = 180;
const PUBLIC_PAGES = [
  '/',
  '/register',
  '/legal',
  '/legal/terminos',
  '/legal/privacidad',
  '/legal/cookies',
];

/** Equivalencia con los eventos estándar de Meta. */
const META_EVENTS: Record<MeasurementEvent, string> = {
  contacto_whatsapp: 'Contact',
  contacto_email: 'Contact',
  alta_prueba: 'StartTrial',
};

type Gtag = (...args: unknown[]) => void;
type Fbq = Gtag & {
  callMethod?: Gtag;
  queue: unknown[];
  push: Gtag;
  loaded: boolean;
  version: string;
  disablePushState: boolean;
};

type MeasurementWindow = Window & {
  gtag?: Gtag;
  fbq?: Fbq;
  _fbq?: Fbq;
};

let started = false;

function gaId(): string {
  return process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() ?? '';
}

function pixelId(): string {
  return process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim() ?? '';
}

function loadScript(src: string): void {
  const script = document.createElement('script');
  script.async = true;
  script.src = src;
  document.head.appendChild(script);
}

export function isMeasurementConfigured(): boolean {
  return gaId() !== '' || pixelId() !== '';
}

export function isMeasuredPage(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return PUBLIC_PAGES.includes(path);
}

export function readConsent(cookies: string = document.cookie): ConsentChoice | null {
  const value = cookies
    .split('; ')
    .find((cookie) => cookie.startsWith(`${CONSENT_COOKIE}=`))
    ?.slice(CONSENT_COOKIE.length + 1);
  return value === 'si' || value === 'no' ? value : null;
}

export function consentCookie(choice: ConsentChoice, hostname: string): string {
  const shared = hostname === 'opusorg.com' || hostname.endsWith('.opusorg.com');
  return [
    `${CONSENT_COOKIE}=${choice}`,
    'path=/',
    `max-age=${CONSENT_DAYS * 24 * 60 * 60}`,
    'samesite=lax',
    ...(shared ? ['domain=.opusorg.com', 'secure'] : []),
  ].join('; ');
}

/** Guarda la elección. Si se retira un permiso ya dado, recarga para descargar los scripts. */
export function saveConsent(choice: ConsentChoice): void {
  document.cookie = consentCookie(choice, window.location.hostname);
  window.dispatchEvent(new Event(CONSENT_CHANGED_EVENT));
  if (choice === 'no' && started) window.location.reload();
}

function canMeasure(): boolean {
  return (
    isMeasurementConfigured() && isMeasuredPage(window.location.pathname) && readConsent() === 'si'
  );
}

function startGoogleAnalytics(id: string): void {
  const w = window as MeasurementWindow;
  // Opt-out oficial de Google, evaluado en cada envío: al salir de las páginas públicas deja de medir.
  Object.defineProperty(window, `ga-disable-${id}`, {
    configurable: true,
    get: () => !canMeasure(),
  });
  // Fragmento oficial: gtag.js necesita el objeto arguments, no un array.
  const inline = document.createElement('script');
  inline.textContent =
    'window.dataLayer=window.dataLayer||[];window.gtag=function(){window.dataLayer.push(arguments);};';
  document.head.appendChild(inline);
  w.gtag?.('js', new Date());
  w.gtag?.('config', id, { allow_google_signals: false, allow_ad_personalization_signals: false });
  loadScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`);
}

function startMetaPixel(id: string): void {
  const w = window as MeasurementWindow;
  if (!w.fbq) {
    const fbq: Fbq = ((...args: unknown[]) => {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue.push(args);
    }) as Fbq;
    fbq.queue = [];
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = '2.0';
    w.fbq = fbq;
    w._fbq = fbq;
    loadScript('https://connect.facebook.net/en_US/fbevents.js');
  }
  // Sin eventos automáticos: solo se envía lo que pide este módulo.
  w.fbq.disablePushState = true;
  w.fbq('set', 'autoConfig', false, id);
  w.fbq('init', id);
}

/** Registra la visita a una página pública. Los cambios de página en Analytics los detecta la medición mejorada. */
export function measurePageView(): void {
  if (!canMeasure()) return;
  if (!started) {
    started = true;
    if (gaId()) startGoogleAnalytics(gaId());
    if (pixelId()) startMetaPixel(pixelId());
  }
  if (pixelId()) (window as MeasurementWindow).fbq?.('track', 'PageView');
}

/** Registra una acción comercial, sin datos personales. */
export function measureEvent(event: MeasurementEvent): void {
  if (!started || !canMeasure()) return;
  const w = window as MeasurementWindow;
  if (gaId()) w.gtag?.('event', event, { producto: 'syncvete' });
  if (pixelId()) w.fbq?.('track', META_EVENTS[event]);
}

/** Reconoce los enlaces de contacto sin tener que marcar cada botón. */
export function contactEventForHref(href: string): MeasurementEvent | null {
  if (/^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(href)) return 'contacto_whatsapp';
  if (href.startsWith('mailto:')) return 'contacto_email';
  return null;
}
