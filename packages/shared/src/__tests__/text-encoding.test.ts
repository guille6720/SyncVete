import { describe, expect, it } from 'vitest';
import { looksLikeMojibake, parsePlanPricing, repairMojibake } from '../index';

describe('repairMojibake', () => {
  it('repairs UTF-8 text read as Latin-1', () => {
    expect(repairMojibake('Agenda, pacientes e historia clÃ­nica')).toBe(
      'Agenda, pacientes e historia clínica'
    );
    expect(repairMojibake('VacunaciÃ³n y notificaciones')).toBe('Vacunación y notificaciones');
    expect(repairMojibake('Reportes bÃ¡sicos, portal del tutor y auditorÃ­a')).toBe(
      'Reportes básicos, portal del tutor y auditoría'
    );
  });

  it('repairs Windows-1252 punctuation', () => {
    expect(repairMojibake('Pro â€” completo')).toBe('Pro — completo');
  });

  it('leaves correct text untouched', () => {
    for (const text of ['Galería de estudios', 'Año', 'Ñandú Â', 'Hasta 10 usuarios', '']) {
      expect(repairMojibake(text)).toBe(text);
    }
    expect(looksLikeMojibake('Vacunación')).toBe(false);
  });

  it('is applied to pricing highlights', () => {
    const pricing = parsePlanPricing({ highlights: ['ImÃ¡genes clÃ­nicas', 'OK'] });
    expect(pricing.highlights).toEqual(['Imágenes clínicas', 'OK']);
  });
});
