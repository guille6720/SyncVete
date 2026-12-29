import { describe, expect, it } from 'vitest';
import {
  formatSenasaAge,
  formatSenasaSummary,
  senasaContingencyDaysLeft,
  senasaMissing,
  senasaUnlinkedProducts,
  type SenasaPrescriptionData,
} from '../utils/senasa';

const base: SenasaPrescriptionData = {
  status: 'dispensada',
  mode: 'botiquin',
  number: 'R-000001',
  inHistory: false,
  owner: { fullName: 'Ana Pérez', documentType: 'DNI', documentNumber: '30111222' },
  patient: { name: 'Luna', species: 'Canino', breed: 'Mestizo', birthDate: '2024-03-10' },
  items: [
    {
      medication_name: 'Meloxicam',
      presentation: 'Comprimidos 2 mg',
      dose: '0.1 mg/kg',
      frequency: 'cada 24 h',
      duration: '5 días',
      route: 'oral',
      quantity: 1,
      inventory_product_id: 'p1',
      lot_number: 'L-9',
      expires_at: '2027-05-01',
    },
  ],
};

describe('senasa', () => {
  it('accepts complete data and lists every missing field', () => {
    expect(senasaMissing(base)).toEqual([]);
    const missing = senasaMissing({
      ...base,
      owner: { ...base.owner, documentNumber: ' ' },
      patient: { ...base.patient, breed: null, birthDate: null },
      items: [{ ...base.items[0]!, duration: null }],
    });
    expect(missing.map((item) => item.fixIn)).toEqual([
      'owner',
      'patient',
      'patient',
      'prescription',
    ]);
  });

  it('warns about unlinked stock only for botiquín', () => {
    const items = [{ ...base.items[0]!, inventory_product_id: null }];
    expect(senasaUnlinkedProducts({ ...base, items })).toEqual(['Meloxicam']);
    expect(senasaUnlinkedProducts({ ...base, items, mode: 'rve' })).toEqual([]);
  });

  it('formats age and summary', () => {
    const at = new Date(2026, 2, 9);
    expect(formatSenasaAge('2024-03-10', at)).toBe('1 año');
    expect(formatSenasaAge('2026-01-10', at)).toBe('1 mes');
    expect(formatSenasaAge('2027-01-10', at)).toBeNull();
    const text = formatSenasaSummary(base, at);
    expect(text).toContain('DNI: 30111222');
    expect(text).toContain('Vencimiento: 01/05/2027');
    expect(text).toContain('Vía: Oral');
  });

  it('counts calendar days in Argentina', () => {
    // 28/12 22:00 en Argentina; diez días corridos después vence el 7/1.
    const created = '2026-12-29T01:00:00Z';
    expect(senasaContingencyDaysLeft(created, new Date('2026-12-29T02:00:00Z'))).toBe(10);
    expect(senasaContingencyDaysLeft(created, new Date('2027-01-07T15:00:00Z'))).toBe(0);
    expect(senasaContingencyDaysLeft(created, new Date('2027-01-08T15:00:00Z'))).toBe(-1);
  });
});
