// A temporary PostgreSQL with the real migrations. Only Supabase's own schemas are stubs.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const lit = (v) => (v === null ? "null" : `'${String(v).replaceAll("'", "''")}'`);

export function startTempDb(port) {
  const dir = mkdtempSync(join(tmpdir(), "swdb-"));
  const env = { ...process.env, LC_ALL: "C", PGOPTIONS: "-c client_min_messages=error" };
  const run = (cmd, args, input) =>
    execFileSync(cmd, args, { env, input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
  const sql = (text) =>
    run("psql", ["-h", dir, "-p", String(port), "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-qAt"], text).trim();
  const as = (user, text) =>
    sql(`set role authenticated; set request.jwt.claim.sub = '${user}'; ${text}`);
  // What the edge function's Supabase client does.
  const rpc = async (name, args) => {
    const params = Object.entries(args).map(([k, v]) => `${k} => ${lit(v)}`).join(", ");
    return JSON.parse(
      sql(`set role service_role; select coalesce(json_agg(r), '[]') from ${name}(${params}) r`)
    );
  };
  const stop = () => {
    try {
      run("pg_ctl", ["-D", join(dir, "db"), "-m", "immediate", "stop"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  run("initdb", ["-D", join(dir, "db"), "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C"]);
  execFileSync("pg_ctl", ["-D", join(dir, "db"), "-o", `-p ${port} -k ${dir} -h ''`, "-l", join(dir, "log"), "-w", "start"], { env, stdio: "ignore" });
  sql(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema vault; create schema net; create schema cron;
    create table auth.users (id uuid primary key, phone text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    create publication supabase_realtime;
    create table vault.decrypted_secrets (name text, decrypted_secret text);
    create table net.calls (url text, headers jsonb);
    create function net.http_post(url text, headers jsonb, body jsonb) returns void language sql
      as $$ insert into net.calls values (url, headers) $$;
    create table cron.job_run_details (end_time timestamptz);
    create function cron.schedule(text, text, text) returns void language sql as $$ select $$;`);
  const migrations = new URL("../supabase/migrations/", import.meta.url);
  for (const file of readdirSync(migrations).sort()) {
    sql(readFileSync(new URL(file, migrations), "utf8").replace(/CREATE EXTENSION.*;/g, ""));
  }

  return { sql, as, rpc, stop };
}
