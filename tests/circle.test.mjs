// Checks linked phones against the real migrations and the real push code.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { dispatchPushes } from "../supabase/functions/safe-journey-escalation/dispatch.ts";
import { startTempDb } from "./temp-db.mjs";

const id = (n) => `${String(n).repeat(8)}-1111-1111-1111-111111111111`;
const [ALICE, BOB, EVE] = [id(1), id(2), id(3)];
let sql, as, rpc, stop;

const state = (user) => JSON.parse(as(user, "select circle_state()") || "null");
const link = (...others) => {
  const { code } = JSON.parse(as(ALICE, "select create_circle_code('Alice')"));
  others.forEach((user) => as(user, `select join_circle('${code}', 'Friend')`));
  return code;
};

before(() => {
  ({ sql, as, rpc, stop } = startTempDb(54997));
  for (let n = 1; n <= 6; n++) sql(`insert into auth.users (id) values ('${id(n)}')`);
});
beforeEach(() => sql("delete from circles; delete from safe_journeys; delete from net.calls"));
after(() => stop());

test("a code links phones, however it is typed", () => {
  const { code } = JSON.parse(as(ALICE, "select create_circle_code('Alice')"));
  assert.match(code, /^[0-9A-F]{8}$/);
  as(BOB, `select join_circle(' ${code.slice(0, 4).toLowerCase()}-${code.slice(4)} ', 'Bob')`);
  assert.deepEqual(state(ALICE).members.map((m) => [m.name, m.me]), [["Alice", true], ["Bob", false]]);
});

test("wrong, old and replaced codes do not work", () => {
  assert.throws(() => as(BOB, "select join_circle('00000000', 'Bob')"), /wrong or has expired/);
  const first = link();
  const second = link();
  assert.throws(() => as(BOB, `select join_circle('${first}', 'Bob')`), /wrong or has expired/);
  sql("update circles set code_expires_at = now() - interval '1 second'");
  assert.throws(() => as(BOB, `select join_circle('${second}', 'Bob')`), /wrong or has expired/);
  assert.equal(state(ALICE).code, null);
});

test("a group holds 5 phones, and a phone one group", () => {
  const code = link(BOB, EVE, id(4), id(5));
  assert.throws(() => as(id(6), `select join_circle('${code}', 'Six')`), /already has 5 phones/);
  const other = JSON.parse(as(id(6), "select create_circle_code('Six')")).code;
  assert.throws(() => as(BOB, `select join_circle('${other}', 'Bob')`), /already linked/);
});

test("an alert shows the live location to the group only, until it ends", () => {
  link(BOB);
  assert.deepEqual(state(BOB).alerts, []);
  assert.equal(as(ALICE, "select raise_circle_alert(null, null)"), "1");
  assert.equal(state(BOB).alerts[0].lat, null);
  as(ALICE, "select move_circle_alert(12.9, 77.5)");
  const [alert] = state(BOB).alerts;
  assert.deepEqual([alert.name, alert.mine, alert.lat, alert.lng], ["Alice", false, 12.9, 77.5]);
  assert.equal(state(EVE), null);
  as(ALICE, "select end_circle_alert()");
  as(ALICE, "select move_circle_alert(13, 78)"); // a late update
  assert.deepEqual(state(BOB).alerts, []);
});

test("an alert without linked phones reaches nobody, and says so", () => {
  assert.equal(as(EVE, "select raise_circle_alert(1, 1)"), "0");
  link();
  assert.equal(as(ALICE, "select raise_circle_alert(1, 1)"), "0");
});

test("a Safe Journey emergency alerts the group, and checking in ends it", () => {
  link(BOB);
  const journey = as(ALICE, `insert into safe_journeys (user_id, start_name, start_lat, start_lng,
      destination_name, destination_lat, destination_lng, expected_arrival_at, escalation_at,
      grace_period_minutes, last_known_lat, last_known_lng, emergency_contacts)
    values ('${ALICE}', 'Office', 12.9, 77.5, 'Home', 12.95, 77.6, now() - interval '2 minutes',
      now() - interval '1 minute', 1, 12.91, 77.51, '[]') returning id`);
  sql("select run_journey_watch()");
  assert.equal(state(BOB).alerts[0].lat, 12.91);
  as(ALICE, `update safe_journeys set last_known_lat = 12.92 where id = '${journey}'`);
  assert.equal(state(BOB).alerts[0].lat, 12.92);
  as(ALICE, `select confirm_safe_arrival('${journey}', '${ALICE}')`);
  assert.deepEqual(state(BOB).alerts, []);
});

test("nobody can read the tables or act for someone else", () => {
  link(BOB);
  as(ALICE, "select raise_circle_alert(1, 2)");
  for (const table of ["circles", "circle_members", "circle_alerts"]) {
    assert.throws(() => as(EVE, `select * from ${table}`), /permission denied/);
  }
  assert.throws(() => as(EVE, `select set_circle_alert('${ALICE}', 1, 1, now())`), /permission denied/);
  assert.throws(() => as(EVE, "select * from claim_circle_pushes()"), /permission denied/);
  assert.throws(() => sql("set role anon; select circle_state()"), /permission denied/);
  as(BOB, "select end_circle_alert()");
  assert.equal(state(BOB).alerts.length, 1);
});

test("leaving hides everything, and the last phone deletes the group", () => {
  link(BOB);
  as(ALICE, "select raise_circle_alert(1, 2)");
  as(BOB, "select leave_circle()");
  assert.equal(state(BOB), null);
  as(ALICE, "select leave_circle()");
  assert.equal(sql("select count(*) from circles"), "0");
});

test("the push goes once to the other phones, and is retried when refused", async () => {
  link(BOB);
  as(ALICE, "select save_push_token('ExponentPushToken[alice]')");
  as(BOB, "select save_push_token('ExponentPushToken[bob]')");
  as(ALICE, "select raise_circle_alert(1, 2)");
  sql(`insert into vault.decrypted_secrets values ('project_url', 'https://x.test'), ('journey_cron_secret', 's')`);
  sql("select run_journey_watch()");
  assert.equal(sql("select count(*) from net.calls"), "1");

  const pushes = [];
  const expo = (status) => async (_url, init) => {
    pushes.push(...JSON.parse(init.body));
    return Response.json({ data: [{ status }] });
  };
  assert.deepEqual(await dispatchPushes(rpc, expo("error")), { sent: 0, failed: 1 });
  sql("update circle_alerts set next_push_at = now()");
  assert.deepEqual(await dispatchPushes(rpc, expo("ok")), { sent: 1, failed: 0 });
  assert.deepEqual(await dispatchPushes(rpc, expo("ok")), { sent: 0, failed: 0 });
  assert.deepEqual(pushes.map((p) => p.to), ["ExponentPushToken[bob]", "ExponentPushToken[bob]"]);
  assert.equal(pushes[0].title, "Alice needs help");
});
