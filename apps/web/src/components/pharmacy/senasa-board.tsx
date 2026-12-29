'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  setMovementSenasaDeclared,
  type SenasaBoardMovement,
  type SenasaBoardPrescription,
} from '@/actions/senasa';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { usePendingAction } from '@/lib/hooks/use-pending-action';
import {
  SENASA_CONTINGENCY_DAYS,
  SENASA_MODE_LABELS,
  formatClinicalEntryDateTime,
  senasaContingencyDaysLeft,
} from '@sincvete/shared';

function nextStep(item: SenasaBoardPrescription): string {
  if (!item.mode) return 'Falta indicar cómo se usó';
  if (item.missing > 0)
    return `Falta${item.missing === 1 ? '' : 'n'} ${item.missing} dato${item.missing === 1 ? '' : 's'}`;
  if (item.mode === 'rve') return 'Falta el código CUVE';
  return item.inHistory ? 'Lista para cargar en SIGTRAZAVET' : 'Falta registrar en la ficha';
}

export function SenasaBoard({
  prescriptions,
  movements,
  canWriteInventory,
}: {
  prescriptions: SenasaBoardPrescription[];
  movements: SenasaBoardMovement[];
  canWriteInventory: boolean;
}) {
  const router = useRouter();
  const [pending, runPending] = usePendingAction();
  const [error, setError] = useState<string | null>(null);

  const declare = (id: string) => {
    void runPending(async () => {
      setError(null);
      const result = await setMovementSenasaDeclared(id, true);
      if (result.success) router.refresh();
      else setError(result.error ?? 'No se pudo actualizar');
    });
  };

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Recetas pendientes ({prescriptions.length})</h2>
        {prescriptions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No hay recetas pendientes.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {prescriptions.map((item) => (
              <li key={item.id}>
                <Link
                  href={`/farmacia/${item.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm hover:bg-muted/40"
                >
                  <span>
                    <span className="font-medium">
                      {item.number ?? 'Receta'} · {item.patientName}
                    </span>
                    <span className="block text-muted-foreground">
                      {item.ownerName} · {formatClinicalEntryDateTime(item.date)}
                      {item.mode ? ` · ${SENASA_MODE_LABELS[item.mode]}` : ''}
                    </span>
                  </span>
                  <Badge
                    variant={
                      item.mode && item.missing === 0 && (item.mode === 'rve' || item.inHistory)
                        ? 'success'
                        : 'warning'
                    }
                  >
                    {nextStep(item)}
                  </Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold">Cambios de stock ({movements.length})</h2>
          <p className="text-sm text-muted-foreground">
            Roturas, vencimientos, pérdidas y ajustes de medicamentos y vacunas. El plazo para
            declararlos es de {SENASA_CONTINGENCY_DAYS} días corridos.
          </p>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        {movements.length === 0 ? (
          <p className="text-sm text-muted-foreground">No hay cambios de stock pendientes.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {movements.map((item) => {
              const left = senasaContingencyDaysLeft(item.createdAt);
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"
                >
                  <div>
                    <Link
                      href={`/inventario/${item.productId}`}
                      className="font-medium hover:underline"
                    >
                      {item.productName}
                    </Link>
                    <p className="text-muted-foreground">
                      {item.type === 'descarte' ? 'Descarte' : 'Ajuste'}: de {item.before} a{' '}
                      {item.after} · {formatClinicalEntryDateTime(item.createdAt)}
                      {item.lot ? ` · Lote ${item.lot}` : ''}
                      {item.reason ? ` · ${item.reason}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={left < 0 ? 'destructive' : left <= 3 ? 'warning' : 'default'}>
                      {left < 0
                        ? 'Plazo vencido'
                        : left === 0
                          ? 'Vence hoy'
                          : `Queda${left === 1 ? '' : 'n'} ${left} día${left === 1 ? '' : 's'}`}
                    </Badge>
                    {canWriteInventory && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() => declare(item.id)}
                      >
                        Ya lo declaré
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
