import {
  PRESCRIPTION_ROUTE_LABELS,
  type PrescriptionRoute,
  type PrescriptionStatus,
} from '../constants/pharmacy';

/** Preparación para SENASA Res. 654/2026. SyncVete no transmite nada a SENASA. */
export const SENASA_MODES = ['botiquin', 'rve', 'no_aplica'] as const;
export type SenasaMode = (typeof SENASA_MODES)[number];

export const SENASA_MODE_LABELS: Record<SenasaMode, string> = {
  botiquin: 'De mi botiquín (autoconsumo)',
  rve: 'Con receta electrónica (RVE)',
  no_aplica: 'No corresponde declarar',
};

export const SENASA_RESOLUTION_URL =
  'https://www.boletinoficial.gob.ar/detalleAviso/primera/344632/20260721';

/** Art. 12: las contingencias de stock se declaran dentro de 10 días corridos. */
export const SENASA_CONTINGENCY_DAYS = 10;
/** Art. 18 d: la RVE para mascotas vence a los 30 días corridos. */
export const SENASA_RVE_VALIDITY_DAYS = 30;
/** Ventana que muestra el tablero de pendientes. */
export const SENASA_BOARD_DAYS = 60;

const DAY_MS = 86_400_000;

export interface SenasaPrescriptionData {
  status: PrescriptionStatus;
  mode: SenasaMode | null;
  number: string | null;
  inHistory: boolean;
  owner: {
    fullName: string | null;
    documentType: string | null;
    documentNumber: string | null;
  };
  patient: {
    name: string | null;
    species: string | null;
    breed: string | null;
    birthDate: string | null;
  };
  items: Array<{
    medication_name: string;
    presentation?: string | null;
    dose: string;
    frequency: string;
    duration: string | null;
    route: PrescriptionRoute;
    quantity: number;
    inventory_product_id: string | null;
    lot_number?: string | null;
    expires_at?: string | null;
  }>;
}

export interface SenasaMissing {
  label: string;
  /** Dónde se completa el dato. */
  fixIn: 'owner' | 'patient' | 'prescription';
}

const has = (value: string | null | undefined) => Boolean(value?.trim());

/** Datos mínimos del art. 18 d, que el art. 20 también exige en la ficha clínica. */
export function senasaMissing(data: SenasaPrescriptionData): SenasaMissing[] {
  const missing: SenasaMissing[] = [];
  if (!has(data.owner.fullName)) missing.push({ label: 'Nombre del tutor', fixIn: 'owner' });
  if (!has(data.owner.documentNumber)) {
    missing.push({ label: 'DNI, CUIT o pasaporte del tutor', fixIn: 'owner' });
  }
  if (!has(data.patient.name)) missing.push({ label: 'Nombre del animal', fixIn: 'patient' });
  if (!has(data.patient.species)) missing.push({ label: 'Especie', fixIn: 'patient' });
  if (!has(data.patient.breed)) missing.push({ label: 'Raza', fixIn: 'patient' });
  if (!data.patient.birthDate) {
    missing.push({ label: 'Fecha de nacimiento (para la edad)', fixIn: 'patient' });
  }
  for (const item of data.items) {
    if (!has(item.duration)) {
      missing.push({
        label: `Duración del tratamiento de ${item.medication_name}`,
        fixIn: 'prescription',
      });
    }
  }
  return missing;
}

/** Productos de botiquín que no descontaron stock al dispensar: avisa, no bloquea. */
export function senasaUnlinkedProducts(data: SenasaPrescriptionData): string[] {
  if (data.mode !== 'botiquin') return [];
  return data.items
    .filter((item) => !item.inventory_product_id || item.quantity <= 0)
    .map((item) => item.medication_name);
}

export function formatSenasaAge(birthDate: string | null, at: Date = new Date()): string | null {
  if (!birthDate) return null;
  const [year, month, day] = birthDate.slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return null;
  let months = (at.getFullYear() - year) * 12 + (at.getMonth() + 1 - month);
  if (at.getDate() < day) months -= 1;
  if (months < 0) return null;
  if (months < 12) return `${months} ${months === 1 ? 'mes' : 'meses'}`;
  const years = Math.floor(months / 12);
  return `${years} ${years === 1 ? 'año' : 'años'}`;
}

/** Texto para copiar en SIGTRAZAVET o asentar en la ficha clínica. */
export function formatSenasaSummary(data: SenasaPrescriptionData, at: Date = new Date()): string {
  const or = (value: string | null | undefined) => (has(value) ? value!.trim() : 'SIN DATO');
  const lines = [
    `Titular: ${or(data.owner.fullName)}`,
    `${data.owner.documentType?.trim() || 'Documento'}: ${or(data.owner.documentNumber)}`,
    `Animal: ${or(data.patient.name)}`,
    `Especie: ${or(data.patient.species)}`,
    `Raza: ${or(data.patient.breed)}`,
    `Edad: ${or(formatSenasaAge(data.patient.birthDate, at))}`,
  ];
  data.items.forEach((item, index) => {
    lines.push('', `Producto ${index + 1}: ${item.medication_name}`);
    if (has(item.presentation)) lines.push(`Presentación: ${item.presentation}`);
    lines.push(
      `Dosis: ${item.dose}`,
      `Frecuencia: ${item.frequency}`,
      `Duración: ${or(item.duration)}`,
      `Vía: ${PRESCRIPTION_ROUTE_LABELS[item.route]}`
    );
    if (item.quantity > 0) lines.push(`Cantidad: ${item.quantity}`);
    if (has(item.lot_number)) lines.push(`Lote: ${item.lot_number}`);
    if (item.expires_at) {
      lines.push(`Vencimiento: ${item.expires_at.slice(0, 10).split('-').reverse().join('/')}`);
    }
  });
  return lines.join('\n');
}

/** Días que quedan para declarar; negativo si ya venció. */
export function senasaContingencyDaysLeft(createdAt: string, now: Date = new Date()): number {
  const day = (date: Date) =>
    Date.parse(date.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }));
  return SENASA_CONTINGENCY_DAYS - Math.round((day(now) - day(new Date(createdAt))) / DAY_MS);
}
