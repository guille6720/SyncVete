/**
 * Public sales and support channels (defaults below), overridable per environment:
 * - NEXT_PUBLIC_CONTACT_EMAIL: e.g. hola@syncvete.com
 * - NEXT_PUBLIC_CONTACT_WHATSAPP: international number, digits only or with + and spaces (e.g. +54 9 11 1234-5678)
 */

export type ContactChannels = {
  email: string | null;
  whatsappNumber: string | null;
};

function cleanEmail(value: string | undefined): string | null {
  const email = value?.trim();
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

function cleanWhatsapp(value: string | undefined): string | null {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

/** Official SyncVete channels, used when the environment does not override them. */
export const DEFAULT_CONTACT_EMAIL = 'soporte@opusorg.com';
export const DEFAULT_CONTACT_WHATSAPP = '5491154248796';

export function getContactChannels(
  env: Record<string, string | undefined> = {
    NEXT_PUBLIC_CONTACT_EMAIL: process.env.NEXT_PUBLIC_CONTACT_EMAIL || DEFAULT_CONTACT_EMAIL,
    NEXT_PUBLIC_CONTACT_WHATSAPP:
      process.env.NEXT_PUBLIC_CONTACT_WHATSAPP || DEFAULT_CONTACT_WHATSAPP,
  }
): ContactChannels {
  return {
    email: cleanEmail(env.NEXT_PUBLIC_CONTACT_EMAIL),
    whatsappNumber: cleanWhatsapp(env.NEXT_PUBLIC_CONTACT_WHATSAPP),
  };
}

export function whatsappContactHref(number: string, message: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

export function emailContactHref(email: string, subject: string): string {
  return `mailto:${email}?subject=${encodeURIComponent(subject)}`;
}

export const SALES_MESSAGE =
  'Hola, quiero consultar por el plan Enterprise de SyncVete para mi clínica.';
export const SUPPORT_MESSAGE = 'Hola, necesito ayuda con SyncVete.';

/** Best channel to talk to sales, or null when none is configured. */
export function salesContactHref(channels: ContactChannels = getContactChannels()): string | null {
  if (channels.whatsappNumber) return whatsappContactHref(channels.whatsappNumber, SALES_MESSAGE);
  if (channels.email) return emailContactHref(channels.email, 'Consulta plan Enterprise');
  return null;
}

export function supportContactHref(
  channels: ContactChannels = getContactChannels()
): string | null {
  if (channels.whatsappNumber) return whatsappContactHref(channels.whatsappNumber, SUPPORT_MESSAGE);
  if (channels.email) return emailContactHref(channels.email, 'Soporte SyncVete');
  return null;
}

export function formatWhatsappNumber(digits: string): string {
  return `+${digits}`;
}
