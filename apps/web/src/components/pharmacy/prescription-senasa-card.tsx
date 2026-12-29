'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, CircleAlert, Copy } from 'lucide-react';
import {
  registerPrescriptionInHistory,
  savePrescriptionSenasa,
  setPrescriptionSenasaDeclared,
} from '@/actions/senasa';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { usePendingAction } from '@/lib/hooks/use-pending-action';
import {
  SENASA_MODES,
  SENASA_MODE_LABELS,
  SENASA_RESOLUTION_URL,
  SENASA_RVE_VALIDITY_DAYS,
  formatClinicalEntryDateTime,
  formatSenasaSummary,
  senasaMissing,
  senasaUnlinkedProducts,
  type ActionResult,
  type PrescriptionItem,
  type PrescriptionListRow,
  type SenasaMode,
  type SenasaPrescriptionData,
} from '@sincvete/shared';

interface PrescriptionSenasaCardProps {
  prescription: PrescriptionListRow;
  items: PrescriptionItem[];
  data: SenasaPrescriptionData;
  canWrite: boolean;
}

export function PrescriptionSenasaCard({
  prescription,
  items,
  data,
  canWrite,
}: PrescriptionSenasaCardProps) {
  const router = useRouter();
  const [pending, runPending] = usePendingAction();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [mode, setMode] = useState<SenasaMode>(data.mode ?? 'botiquin');
  const [cuve, setCuve] = useState('');
  const [fields, setFields] = useState(() =>
    items.map((item) => ({
      id: item.id,
      presentation: item.presentation ?? '',
      duration: item.duration ?? '',
      lot_number: item.lot_number ?? '',
      expires_at: item.expires_at ?? '',
    }))
  );

  if (prescription.status === 'anulada') return null;

  const declared = Boolean(prescription.senasa_declared_at);
  const editable = canWrite && !declared;
  const dispensed = prescription.status === 'dispensada';
  const missing = senasaMissing(data);
  const unlinked = senasaUnlinkedProducts(data);
  const applies = data.mode !== null && data.mode !== 'no_aplica';
  const summary = formatSenasaSummary(data, new Date(prescription.prescribed_at));

  const run = (action: () => Promise<ActionResult>, done: string) => {
    void runPending(async () => {
      setError(null);
      setMessage(null);
      const result = await action();
      if (result.success) {
        setMessage(done);
        router.refresh();
      } else {
        setError(result.error ?? 'No se pudo completar');
      }
    });
  };

  const updateField = (index: number, patch: Partial<(typeof fields)[number]>) =>
    setFields((current) =>
      current.map((field, i) => (i === index ? { ...field, ...patch } : field))
    );

  const copySummary = async () => {
    setError(null);
    try {
      await navigator.clipboard.writeText(summary);
      setMessage('Datos copiados.');
    } catch {
      setError('El navegador no permitió copiar. Seleccioná el texto y copialo a mano.');
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>SENASA</CardTitle>
          {declared ? (
            <Badge variant="success">Declarada</Badge>
          ) : data.mode === 'no_aplica' ? (
            <Badge variant="default">No corresponde</Badge>
          ) : (
            <Badge variant="warning">Pendiente</Badge>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          Prepara los datos que pide la{' '}
          <a
            href={SENASA_RESOLUTION_URL}
            target="_blank"
            rel="noreferrer"
            className="text-primary hover:underline"
          >
            Resolución 654/2026
          </a>
          . SyncVete no los envía: la carga se hace en SIGTRAZAVET con tu clave fiscal.
        </p>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="max-w-sm space-y-2">
          <Label htmlFor="senasaMode">¿Cómo se usó el producto?</Label>
          <Select
            id="senasaMode"
            value={mode}
            disabled={!editable}
            onChange={(event) => setMode(event.target.value as SenasaMode)}
          >
            {SENASA_MODES.map((value) => (
              <option key={value} value={value}>
                {SENASA_MODE_LABELS[value]}
              </option>
            ))}
          </Select>
        </div>

        {mode !== 'no_aplica' &&
          items.map((item, index) => {
            const field = fields[index];
            if (!field) return null;
            return (
              <fieldset key={item.id} className="rounded-lg border p-3">
                <legend className="px-1 text-sm font-medium">{item.medication_name}</legend>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <SenasaInput
                    id={`presentation_${item.id}`}
                    label="Presentación"
                    placeholder="Comprimidos 50 mg x 10"
                    maxLength={120}
                    disabled={!editable}
                    value={field.presentation}
                    onChange={(value) => updateField(index, { presentation: value })}
                  />
                  <SenasaInput
                    id={`duration_${item.id}`}
                    label="Duración"
                    maxLength={80}
                    disabled={!editable || Boolean(item.duration)}
                    value={field.duration}
                    onChange={(value) => updateField(index, { duration: value })}
                  />
                  <SenasaInput
                    id={`lot_${item.id}`}
                    label="Lote (opcional)"
                    maxLength={80}
                    disabled={!editable || dispensed}
                    value={field.lot_number}
                    onChange={(value) => updateField(index, { lot_number: value })}
                  />
                  <SenasaInput
                    id={`expires_${item.id}`}
                    label="Vencimiento (opcional)"
                    type="date"
                    disabled={!editable || dispensed}
                    value={field.expires_at}
                    onChange={(value) => updateField(index, { expires_at: value })}
                  />
                </div>
              </fieldset>
            );
          })}

        {editable && (
          <div className="space-y-2">
            <Button
              variant={data.mode ? 'outline' : 'default'}
              isPending={pending}
              onClick={() =>
                run(() => savePrescriptionSenasa(prescription.id, mode, fields), 'Datos guardados.')
              }
            >
              Guardar datos
            </Button>
            {!dispensed && mode !== 'no_aplica' && (
              <p className="text-xs text-muted-foreground">
                Cargá el lote antes de dispensar para que quede en el movimiento de stock.
              </p>
            )}
          </div>
        )}

        {applies && (
          <div className="space-y-3 border-t pt-4">
            {missing.length > 0 ? (
              <div className="space-y-2">
                <p className="text-sm font-medium">Faltan datos obligatorios</p>
                <ul className="space-y-1 text-sm">
                  {missing.map((item) => (
                    <li key={item.label} className="flex items-start gap-2">
                      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                      <span>
                        {item.label}
                        {item.fixIn !== 'prescription' && canWrite && (
                          <>
                            {' · '}
                            <Link
                              className="text-primary hover:underline"
                              href={
                                item.fixIn === 'owner'
                                  ? `/tutores/${prescription.owner_id}/editar`
                                  : `/pacientes/${prescription.patient_id}/editar`
                              }
                            >
                              Completar
                            </Link>
                          </>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="flex items-center gap-2 text-sm">
                <Check className="h-4 w-4 text-primary" />
                Están todos los datos obligatorios.
              </p>
            )}
            {unlinked.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Sin descuento de stock: {unlinked.join(', ')}. Registrá la salida en{' '}
                <Link href="/inventario" className="text-primary hover:underline">
                  Inventario
                </Link>
                .
              </p>
            )}

            {missing.length === 0 && (
              <>
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border bg-muted/40 p-3 font-sans text-sm">
                  {summary}
                </pre>
                <Button variant="outline" size="sm" onClick={() => void copySummary()}>
                  <Copy className="mr-2 h-4 w-4" />
                  Copiar datos
                </Button>
              </>
            )}

            {data.mode === 'botiquin' && !dispensed && (
              <p className="text-sm text-muted-foreground">
                Dispensá la receta para descontar el stock y seguir con la ficha clínica.
              </p>
            )}

            {editable && missing.length === 0 && data.mode === 'botiquin' && dispensed && (
              <div className="flex flex-wrap gap-2">
                {!data.inHistory ? (
                  <Button
                    isPending={pending}
                    onClick={() =>
                      run(
                        () => registerPrescriptionInHistory(prescription.id),
                        'Registrada en la ficha clínica.'
                      )
                    }
                  >
                    Registrar en la ficha
                  </Button>
                ) : (
                  <Button
                    isPending={pending}
                    onClick={() =>
                      run(
                        () => setPrescriptionSenasaDeclared(prescription.id, true),
                        'Marcada como declarada.'
                      )
                    }
                  >
                    Ya la cargué en SIGTRAZAVET
                  </Button>
                )}
              </div>
            )}

            {editable && missing.length === 0 && data.mode === 'rve' && (
              <div className="flex max-w-xl flex-wrap items-end gap-2">
                <div className="min-w-56 flex-1 space-y-2">
                  <Label htmlFor="senasaCuve">Código CUVE de la receta</Label>
                  <Input
                    id="senasaCuve"
                    value={cuve}
                    maxLength={80}
                    onChange={(event) => setCuve(event.target.value)}
                  />
                </div>
                <Button
                  isPending={pending}
                  disabled={pending || cuve.trim().length < 4}
                  onClick={() =>
                    run(
                      () => setPrescriptionSenasaDeclared(prescription.id, true, cuve),
                      'Receta electrónica registrada.'
                    )
                  }
                >
                  Guardar código
                </Button>
                <p className="w-full text-xs text-muted-foreground">
                  La receta electrónica para mascotas vale {SENASA_RVE_VALIDITY_DAYS} días corridos
                  desde que la emitís.
                </p>
              </div>
            )}

            {declared && prescription.senasa_declared_at && (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span>
                  Declarada el {formatClinicalEntryDateTime(prescription.senasa_declared_at)}
                  {prescription.senasa_cuve ? ` · CUVE ${prescription.senasa_cuve}` : ''}
                </span>
                {canWrite && (
                  <Button
                    variant="ghost"
                    size="sm"
                    isPending={pending}
                    onClick={() =>
                      run(
                        () => setPrescriptionSenasaDeclared(prescription.id, false),
                        'Volvió a pendientes.'
                      )
                    }
                  >
                    Quitar marca
                  </Button>
                )}
              </div>
            )}
          </div>
        )}

        <div aria-live="polite">
          {error && <p className="text-sm text-destructive">{error}</p>}
          {message && !error && <p className="text-sm text-muted-foreground">{message}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

function SenasaInput({
  id,
  label,
  value,
  onChange,
  ...props
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  maxLength?: number;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} value={value} onChange={(event) => onChange(event.target.value)} {...props} />
    </div>
  );
}
