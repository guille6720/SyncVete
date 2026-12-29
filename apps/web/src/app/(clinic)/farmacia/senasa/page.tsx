import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { canReadPharmacy } from '@/actions/pharmacy';
import { getSenasaBoard } from '@/actions/senasa';
import { SenasaBoard } from '@/components/pharmacy/senasa-board';
import { Button } from '@/components/ui/button';
import { getSessionContext } from '@/lib/session';
import { SENASA_BOARD_DAYS, SENASA_RESOLUTION_URL } from '@sincvete/shared';

export default async function SenasaPage() {
  const [session, canRead] = await Promise.all([getSessionContext(), canReadPharmacy()]);
  if (!session || !canRead) redirect('/dashboard');
  const board = await getSenasaBoard();

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" asChild>
        <Link href="/farmacia">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Volver a farmacia
        </Link>
      </Button>
      <div className="max-w-3xl space-y-2">
        <h1 className="text-2xl font-bold tracking-tight">SENASA</h1>
        <p className="text-muted-foreground">
          Qué te falta para cumplir con la{' '}
          <a
            href={SENASA_RESOLUTION_URL}
            target="_blank"
            rel="noreferrer"
            className="text-primary hover:underline"
          >
            Resolución 654/2026
          </a>
          , en los últimos {SENASA_BOARD_DAYS} días. SyncVete ordena los datos y lleva la cuenta; la
          declaración se carga en SIGTRAZAVET. SENASA define qué productos entran y desde cuándo.
        </p>
      </div>
      <SenasaBoard {...board} canWriteInventory={session.permissions.includes('inventory:write')} />
    </div>
  );
}
