import { describe, expect, it } from 'vitest';
import { getContactChannels, salesContactHref, supportContactHref } from './contact';

describe('contact channels', () => {
  it('returns nothing when not configured', () => {
    const channels = getContactChannels({});
    expect(channels).toEqual({ email: null, whatsappNumber: null });
    expect(salesContactHref(channels)).toBeNull();
    expect(supportContactHref(channels)).toBeNull();
  });

  it('prefers WhatsApp and normalizes the number', () => {
    const channels = getContactChannels({
      NEXT_PUBLIC_CONTACT_EMAIL: 'hola@syncvete.com',
      NEXT_PUBLIC_CONTACT_WHATSAPP: '+54 9 11 1234-5678',
    });
    expect(channels.whatsappNumber).toBe('5491112345678');
    expect(salesContactHref(channels)).toMatch(/^https:\/\/wa\.me\/5491112345678\?text=/);
  });

  it('falls back to email and rejects invalid values', () => {
    const channels = getContactChannels({
      NEXT_PUBLIC_CONTACT_EMAIL: ' hola@syncvete.com ',
      NEXT_PUBLIC_CONTACT_WHATSAPP: '123',
    });
    expect(channels.whatsappNumber).toBeNull();
    expect(supportContactHref(channels)).toBe(
      'mailto:hola@syncvete.com?subject=Soporte%20SyncVete'
    );
    expect(getContactChannels({ NEXT_PUBLIC_CONTACT_EMAIL: 'no-es-email' }).email).toBeNull();
  });
});

describe('default contact channels', () => {
  it('uses the official SyncVete channels when the environment is empty', () => {
    const channels = getContactChannels();
    expect(channels.email).toBe('soporte@opusorg.com');
    expect(channels.whatsappNumber).toBe('5491154248796');
  });
});
