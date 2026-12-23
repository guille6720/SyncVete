'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  CONSENT_CHANGED_EVENT,
  type ConsentChoice,
  contactEventForHref,
  isMeasuredPage,
  isMeasurementConfigured,
  measureEvent,
  measurePageView,
  OPEN_CONSENT_EVENT,
  readConsent,
  saveConsent,
} from '@/lib/measurement';

function subscribeToConsent(onChange: () => void) {
  window.addEventListener(CONSENT_CHANGED_EVENT, onChange);
  return () => window.removeEventListener(CONSENT_CHANGED_EVENT, onChange);
}

function readChoice() {
  return readConsent() ?? 'pendiente';
}

/** Aviso de cookies de medición y registro de contactos en las páginas públicas. */
export function MeasurementConsent() {
  const pathname = usePathname();
  const consent = useSyncExternalStore(subscribeToConsent, readChoice, () => 'desconocida');
  const [reopened, setReopened] = useState(false);

  useEffect(() => {
    measurePageView();
  }, [pathname, consent]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      const contact = link ? contactEventForHref(link.getAttribute('href') ?? '') : null;
      if (contact) measureEvent(contact);
    };
    const onOpen = () => setReopened(true);
    document.addEventListener('click', onClick);
    window.addEventListener(OPEN_CONSENT_EVENT, onOpen);
    return () => {
      document.removeEventListener('click', onClick);
      window.removeEventListener(OPEN_CONSENT_EVENT, onOpen);
    };
  }, []);

  if (!isMeasurementConfigured() || !isMeasuredPage(pathname)) return null;
  if (consent !== 'pendiente' && !reopened) return null;

  const choose = (choice: ConsentChoice) => {
    setReopened(false);
    saveConsent(choice);
  };

  return (
    <div
      role="region"
      aria-label="Aviso de cookies"
      className="fixed inset-x-0 bottom-0 z-[100] p-3 sm:p-4"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 text-slate-700 shadow-lg sm:flex-row sm:items-center">
        <p className="flex-1 text-sm">
          Con tu permiso, usamos cookies de Google Analytics y Meta para saber qué páginas y
          anuncios funcionan.{' '}
          <Link href="/legal/cookies" className="underline">
            Política de cookies
          </Link>
        </p>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => choose('no')}
            className="min-h-11 flex-1 rounded-lg border border-slate-300 px-4 text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            Rechazar
          </button>
          <button
            type="button"
            onClick={() => choose('si')}
            className="min-h-11 flex-1 rounded-lg border border-slate-300 px-4 text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            Aceptar
          </button>
        </div>
      </div>
    </div>
  );
}

/** Enlace del pie para cambiar la elección. No aparece si la medición está apagada. */
export function CookiePreferencesButton({ className }: { className?: string }) {
  if (!isMeasurementConfigured()) return null;
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_CONSENT_EVENT))}
      className={className}
    >
      Preferencias de cookies
    </button>
  );
}
