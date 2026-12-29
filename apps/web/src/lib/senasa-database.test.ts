import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const org = 'a0000000-0000-4000-8000-000000000001';
const otherOrg = 'b0000000-0000-4000-8000-000000000001';
const user = 'a0000000-0000-4000-8000-000000000002';
const rx = 'c0000000-0000-4000-8000-000000000001';
const item = 'c0000000-0000-4000-8000-000000000002';
const product = 'c0000000-0000-4000-8000-000000000003';
let db: PGlite;

const save = (mode: string, items: unknown[] = []) =>
  db.query('select public.save_prescription_senasa($1,$2,$3::jsonb)', [
    rx,
    mode,
    JSON.stringify(items),
  ]);
const declare = (declared: boolean, cuve: string | null = null) =>
  db.query('select public.set_prescription_senasa_declared($1,$2,$3)', [rx, declared, cuve]);
const dispense = () => db.query('select public.dispense_prescription($1)', [rx]);
const one = async <T>(sql: string) => (await db.query<T>(sql)).rows[0]!;

describe('SENASA readiness RPCs', () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create role authenticated; create role anon;
      create schema auth;
      create table auth.users(id uuid primary key);
      insert into auth.users values ('${user}');
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.actor',true),'')::uuid$$;
      create function public.get_user_organization_id() returns uuid language sql stable as $$select nullif(current_setting('request.org',true),'')::uuid$$;
      create function public.has_permission(p text) returns boolean language sql stable as $$select p = any(string_to_array(current_setting('request.perms',true),','))$$;
      create type public.prescription_status as enum ('activa','dispensada','anulada');
      create type public.clinical_entry_type as enum ('nota','consulta');
      create type public.inventory_movement_type as enum ('entrada','salida','ajuste','descarte');
      create table public.clinical_entries(id uuid primary key default gen_random_uuid(),organization_id uuid not null,branch_id uuid not null,patient_id uuid not null,owner_id uuid not null,recorded_by uuid,entry_date timestamptz not null,entry_type public.clinical_entry_type,title text,treatment text,deleted_at timestamptz);
      create table public.prescriptions(id uuid primary key,organization_id uuid,branch_id uuid,patient_id uuid,owner_id uuid,clinical_entry_id uuid,status public.prescription_status,number text,dispensed_at timestamptz,dispensed_by uuid,deleted_at timestamptz);
      create table public.prescription_items(id uuid primary key,prescription_id uuid,inventory_product_id uuid,medication_name text,duration text,quantity numeric,sort_order int default 0,deleted_at timestamptz);
      create table public.inventory_products(id uuid primary key,organization_id uuid,branch_id uuid,quantity numeric,deleted_at timestamptz);
      create table public.inventory_movements(id uuid primary key default gen_random_uuid(),organization_id uuid,branch_id uuid,product_id uuid,movement_type public.inventory_movement_type,quantity numeric,quantity_before numeric,quantity_after numeric,lot_number text,expires_at date,reason text,performed_by uuid,deleted_at timestamptz);
      insert into public.prescriptions values ('${rx}','${org}','${org}','${org}','${org}',null,'activa','R-000001');
      insert into public.prescription_items values ('${item}','${rx}','${product}','Meloxicam',null,2);
      insert into public.inventory_products values ('${product}','${org}','${org}',5);
    `);
    await db.exec(
      readFileSync(
        resolve(process.cwd(), '../../supabase/migrations/20261229010000_senasa_readiness.sql'),
        'utf8'
      )
    );
    await db.exec('grant usage on schema public, auth to authenticated, anon');
  }, 30000);
  beforeEach(async () => {
    await db.exec(
      `begin; set local request.org='${org}'; set local request.actor='${user}'; set local request.perms='clinical:write,inventory:write';`
    );
  });
  afterEach(async () => {
    await db.exec('rollback');
  });
  afterAll(async () => {
    await db.close();
  });

  it('carries the lot into the stock movement and follows the botiquín flow', async () => {
    await save('botiquin', [
      { id: item, duration: '5 días', lot_number: 'L-9', expires_at: '2027-05-01' },
    ]);
    await dispense();
    expect(
      await one('select quantity::float q, lot_number, expires_at::text e from inventory_movements')
    ).toEqual({ q: 2, lot_number: 'L-9', e: '2027-05-01' });

    await save('botiquin', [{ id: item, duration: 'otra', lot_number: 'X', presentation: 'Caja' }]);
    expect(await one('select duration, lot_number, presentation from prescription_items')).toEqual({
      duration: '5 días',
      lot_number: 'L-9',
      presentation: 'Caja',
    });

    const register = () =>
      db.query('select public.register_prescription_in_history($1,$2)', [rx, 'Detalle']);
    await register();
    await register();
    expect(await one('select count(*)::int n from clinical_entries')).toEqual({ n: 1 });

    await declare(true);
    expect(
      await one('select senasa_declared_at is not null d, senasa_declared_by u from prescriptions')
    ).toEqual({ d: true, u: user });
    await expect(save('no_aplica')).rejects.toThrow('ya figura declarada');
  });

  it('requires dispensing for botiquín', async () => {
    await save('botiquin');
    await expect(declare(true)).rejects.toThrow('Primero dispensá');
  });

  it('requires and clears the CUVE for electronic prescriptions', async () => {
    await save('rve');
    await db.exec('savepoint s');
    await expect(declare(true)).rejects.toThrow('CUVE');
    await db.exec('rollback to s');
    await declare(true, ' ABC-123 ');
    expect(await one('select senasa_cuve c from prescriptions')).toEqual({ c: 'ABC-123' });
    await declare(false);
    expect(await one('select senasa_cuve c, senasa_declared_at d from prescriptions')).toEqual({
      c: null,
      d: null,
    });
  });

  it('isolates organizations and permissions', async () => {
    await db.exec(`savepoint s; set local request.org='${otherOrg}'`);
    await expect(save('botiquin')).rejects.toThrow('Receta no encontrada');
    await db.exec(`rollback to s; set local request.perms='clinical:read'`);
    await expect(save('botiquin')).rejects.toThrow('Permiso denegado');
    await db.exec(`rollback to s; set local role anon`);
    await expect(save('botiquin')).rejects.toThrow('permission denied');
  });

  it('only marks waste and adjustments', async () => {
    const add = async (type: string) =>
      (
        await db.query<{ id: string }>(
          `insert into inventory_movements(organization_id,movement_type) values ('${org}','${type}') returning id`
        )
      ).rows[0]!.id;
    const mark = (id: string) =>
      db.query('select public.set_inventory_movement_senasa_declared($1,true)', [id]);
    await mark(await add('descarte'));
    expect(await one('select senasa_declared_at is not null d from inventory_movements')).toEqual({
      d: true,
    });
    await expect(mark(await add('entrada'))).rejects.toThrow('Movimiento no encontrado');
  });
});
