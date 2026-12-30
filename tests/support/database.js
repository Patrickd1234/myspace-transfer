// A fresh, disposable PostgreSQL (PGlite) with our real migrations and seed.
import { readFileSync, readdirSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto"

const SUPABASE_DIR = new URL("../../supabase/", import.meta.url)
const readSql = (path) => readFileSync(new URL(path, SUPABASE_DIR), "utf8")

export const verifyLedgerSql = readSql("verify_ledger.sql")

// The parts Supabase normally provides: its roles, its default grants and its user tables.
const SUPABASE_STUB = `
  create role anon; create role authenticated; create role service_role bypassrls;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  create schema extensions; create extension pgcrypto schema extensions;
  create schema auth;
  create table auth.users (
    instance_id uuid, id uuid primary key, aud text, role text, email text unique,
    encrypted_password text, email_confirmed_at timestamptz, raw_app_meta_data jsonb,
    raw_user_meta_data jsonb, created_at timestamptz, updated_at timestamptz,
    confirmation_token text, recovery_token text, email_change_token_new text, email_change text
  );
  create table auth.identities (
    id uuid primary key, user_id uuid references auth.users (id), provider_id text,
    identity_data jsonb, provider text, last_sign_in_at timestamptz,
    created_at timestamptz, updated_at timestamptz
  );
`

export async function createDatabase() {
  const db = await PGlite.create({ extensions: { pgcrypto } })
  await db.exec(SUPABASE_STUB)
  const migrations = readdirSync(new URL("migrations/", SUPABASE_DIR)).filter((name) => name.endsWith(".sql")).sort()
  for (const name of migrations) await db.exec(readSql(`migrations/${name}`))
  await db.exec(readSql("seed.sql"))
  return db
}

// Back to the starting balances, so every test begins the same way.
export async function resetDatabase(db) {
  await db.exec("truncate auth.users, public.wallets cascade")
  await db.exec(readSql("seed.sql"))
}

// Everything that a transfer could change (the seed's funding is not counted).
export async function snapshot(db) {
  const { rows } = await db.query(`select
    (select balance from wallets where wallet_number = '1000000001') as alice,
    (select balance from wallets where wallet_number = '1000000002') as bob,
    (select count(*)::int from transactions where type = 'TRANSFER') as transfers,
    (select count(*)::int from ledger_entries e join transactions t on t.id = e.transaction_id where t.type = 'TRANSFER') as entries,
    (select count(*)::int from idempotency_keys) as keys`)
  return rows[0]
}

export const START = { alice: 5000000, bob: 1000000, transfers: 0, entries: 0, keys: 0 }
export const AFTER_ONE = { alice: 4500000, bob: 1500000, transfers: 1, entries: 2, keys: 1 }
