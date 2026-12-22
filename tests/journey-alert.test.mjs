// Checks the real alert path: actual migrations in a temporary PostgreSQL and the actual
// edge function code. Only Supabase's own schemas and the Twilio server are replaced.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { dispatchAlerts } from "../supabase/functions/safe-journey-escalation/dispatch.ts";
import { toE164 } from "../src/lib/phone.ts";

const dir = mkdtempSync(join(tmpdir(), "jalert-"));
const env = { ...process.env, LC_ALL: "C", PGOPTIONS: "-c client_min_messages=error" };
const run = (cmd, args, input) =>
  execFileSync(cmd, args, { env, input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
const sql = (text) =>
  run("psql", ["-h", dir, "-p", "54998", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-qAt"], text).trim();
const lit = (v) => (v === null ? "null" : `'${String(v).replaceAll("'", "''")}'`);

const ALICE = "11111111-1111-1111-1111-111111111111";
const EVE = "22222222-2222-2222-2222-222222222222";
const as = (user, text) =>
  sql(`set role authenticated; set request.jwt.claim.sub = '${user}'; ${text}`);

const rpc = async (name, args) => {
  const params = Object.entries(args).map(([k, v]) => `${k} => ${lit(v)}`).join(", ");
  return JSON.parse(
    sql(`set role service_role; select coalesce(json_agg(r), '[]') from ${name}(${params}) r`)
  );
};

const twilio = { accountSid: "AC1", authToken: "secret", from: "+15005550006" };
let messages;
const fakeTwilio = (ok = true) => async (_url, init) => {
  messages.push(Object.fromEntries(new URLSearchParams(init.body)));
  return ok
    ? Response.json({ sid: "SM1" }, { status: 201 })
    : Response.json({ message: "unverified number" }, { status: 400 });
};

const CONTACTS = [{ name: "Mom", phone: "+919876543210" }, { name: "Ravi", phone: "+919876543211" }];
const startJourney = (minutesLate, contacts = CONTACTS) =>
  as(ALICE, `insert into safe_journeys (user_id, start_name, start_lat, start_lng, destination_name,
      destination_lat, destination_lng, expected_arrival_at, escalation_at, grace_period_minutes,
      last_known_lat, last_known_lng, emergency_contacts)
    values ('${ALICE}', 'Office', 12.9, 77.5, 'Home', 12.95, 77.6,
      now() - interval '${minutesLate + 1} minutes', now() - interval '${minutesLate} minutes', 1,
      12.91, 77.51, ${lit(JSON.stringify(contacts))}) returning id`);
const statuses = () => sql("select string_agg(status, ',' order by phone) from journey_alerts");

before(() => {
  run("initdb", ["-D", join(dir, "db"), "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C"]);
  execFileSync("pg_ctl", ["-D", join(dir, "db"), "-o", `-p 54998 -k ${dir} -h ''`, "-l", join(dir, "log"), "-w", "start"], { env, stdio: "ignore" });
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
  sql(`insert into auth.users (id) values ('${ALICE}'), ('${EVE}');
       update profiles set name = 'Alice', phone = '+919000000001' where id = '${ALICE}'`);
});
beforeEach(() => {
  messages = [];
  sql("delete from safe_journeys; delete from sos_alerts; delete from net.calls; delete from vault.decrypted_secrets");
});
after(() => {
  try {
    run("pg_ctl", ["-D", join(dir, "db"), "-m", "immediate", "stop"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a missed check-in messages every guardian exactly once", async () => {
  startJourney(1);
  sql("select run_journey_watch(); select run_journey_watch()");
  assert.deepEqual(await dispatchAlerts(rpc, twilio, fakeTwilio()), { sent: 2, failed: 0 });
  assert.deepEqual(await dispatchAlerts(rpc, twilio, fakeTwilio()), { sent: 0, failed: 0 });
  assert.deepEqual(messages.map((m) => m.To).sort(), ["+919876543210", "+919876543211"]);
  assert.match(messages[0].Body, /Alice \(\+919000000001\) has not confirmed safe arrival at Home/);
  assert.match(messages[0].Body, /q=12\.91,77\.51/);
  assert.equal(statuses(), "sent,sent");
  assert.equal(sql("select count(*) from sos_alerts"), "1");
});

test("the database job calls the edge function only when an alert waits", () => {
  sql(`insert into vault.decrypted_secrets values ('project_url', 'https://x.test'), ('journey_cron_secret', 's3')`);
  startJourney(-10);
  sql("select run_journey_watch()");
  assert.equal(sql("select count(*) from net.calls"), "0");
  startJourney(1);
  sql("select run_journey_watch()");
  assert.equal(
    sql("select url || ' ' || (headers->>'x-cron-secret') from net.calls"),
    "https://x.test/functions/v1/safe-journey-escalation s3"
  );
});

test("missing Vault secrets do not undo the escalation", () => {
  startJourney(1);
  sql("select run_journey_watch()");
  assert.equal(statuses(), "pending,pending");
});

test("a failed send is retried, then given up after 5 tries", async () => {
  startJourney(1, [CONTACTS[0]]);
  sql("select check_overdue_safe_journeys()");
  for (let i = 0; i < 6; i++) {
    await dispatchAlerts(rpc, twilio, fakeTwilio(false));
    sql("update journey_alerts set next_attempt_at = now()");
  }
  assert.equal(messages.length, 5);
  assert.equal(statuses(), "failed");
  assert.match(sql("select last_error from journey_alerts"), /unverified number/);
});

test("checking in on time stops the alert", async () => {
  const id = startJourney(-10);
  assert.equal(as(ALICE, `select confirm_safe_arrival('${id}', '${ALICE}')`), "t");
  sql(`update safe_journeys set escalation_at = now() - interval '1 minute' where id = '${id}'`);
  assert.equal(sql("select check_overdue_safe_journeys()"), "0");
  assert.equal(sql("select count(*) from journey_alerts"), "0");
});

test("extending moves the deadline", () => {
  const id = startJourney(-1);
  as(ALICE, `select extend_safe_journey('${id}', '${ALICE}', 10)`);
  assert.equal(sql("select escalation_at > now() + interval '10 minutes' from safe_journeys"), "t");
});

test("asking for help alerts at once, and says so", async () => {
  const id = startJourney(-10);
  assert.equal(as(ALICE, `select trigger_journey_emergency('${id}', '${ALICE}')`), "t");
  await dispatchAlerts(rpc, { ...twilio, from: "whatsapp:+14155238886" }, fakeTwilio());
  assert.match(messages[0].Body, /asked for help/);
  assert.match(messages[0].To, /^whatsapp:\+91/);
});

test("other users cannot read, stop or trigger a journey", () => {
  const id = startJourney(-10);
  as(EVE, `update profiles set phone = '+919876543210' where id = '${EVE}'`); // poses as a guardian
  assert.equal(as(EVE, "select count(*) from safe_journeys"), "0");
  assert.throws(() => as(EVE, `select confirm_safe_arrival('${id}', '${ALICE}')`), /Not allowed/);
  assert.throws(() => as(EVE, `select trigger_journey_emergency('${id}', '${ALICE}')`), /Not allowed/);
  assert.throws(() => as(EVE, "select * from claim_journey_alerts()"), /permission denied/);
  assert.throws(() => as(EVE, "select run_journey_watch()"), /permission denied/);
});

test("phone numbers become E.164", () => {
  for (const n of ["98765 43210", "+91 98765-43210", "09876543210", "919876543210"]) {
    assert.equal(toE164(n), "+919876543210");
  }
  assert.equal(toE164("+1 415 555 2671"), "+14155552671");
  for (const n of ["12345", "", "hello", "1234567890"]) assert.equal(toE164(n), null);
});
