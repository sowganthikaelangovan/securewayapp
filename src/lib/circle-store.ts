// Linked phones: join a small group with a code, and see a member's live location while
// their alert is on. The rules live in supabase/migrations/20261224100000_circles.sql.
import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ensureDbUser } from "./db-user";
import { getCurrentLiveLocation } from "./location-service";
import {
  getPushToken,
  notifyLinkedPhoneAlert,
  requestNotificationPermissions,
} from "./safe-journey-notifications";

export type CircleAlert = {
  id: string;
  name: string;
  mine: boolean;
  lat: number | null;
  lng: number | null;
  located_at: string | null;
  started_at: string;
};
export type Circle = {
  code: string | null;
  code_expires_at: string | null;
  members: { id: string; name: string; me: boolean }[];
  alerts: CircleAlert[];
};
type State = {
  circle: Circle | null;
  offline: boolean;
  raising: boolean; // SOS pressed, but the server has not confirmed it yet
};

const POLL_MS = 5000;
const initial: State = { circle: null, offline: false, raising: false };
let current = initial;
const subs = new Set<() => void>();
function setState(change: Partial<State>) {
  current = { ...current, ...change };
  subs.forEach((cb) => cb());
}

export function useCircle(): State {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => current,
    () => initial
  );
}

const myAlert = (state: State) => state.circle?.alerts.find((a) => a.mine);
export const isMyAlertOn = (state: State = current) => state.raising || !!myAlert(state);

// What an SOS did, in words that stay true when nobody is linked or the network is down.
export function describeMyAlert(state: State): string {
  if (state.raising) return "Trying to reach your linked phones. Keep the app open.";
  const others = (state.circle?.members.length ?? 1) - 1;
  if (!myAlert(state) || others === 0) return "No phone is linked, so nobody was alerted by the app.";
  return `${others} linked ${others === 1 ? "phone" : "phones"} can see your live location.`;
}

// The database raises readable errors with code P0001; anything else is a connection problem.
function check<T>({ data, error }: { data: T; error: { code?: string; message: string } | null }): T {
  if (!error) return data;
  if (error.code === "P0001") throw new Error(error.message);
  console.warn("Linked phones request failed:", error);
  throw new Error("Could not reach the server. Check your internet and try again.");
}

// Phones that were never linked have no session, and get none just by opening the app.
async function hasSession(): Promise<boolean> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(error.message); // offline with an expired session: still linked
  return !!data.session;
}

// One request at a time, so a slow "raise" can never land after the "end" that follows it.
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const result = queue.then(job);
  queue = result.catch(() => {});
  return result;
}

const announced = new Set<string>();
let pushTokenSaved = false;
function applyCircle(circle: Circle | null) {
  setState({ circle, offline: false });
  for (const alert of circle?.alerts ?? []) {
    if (alert.mine || announced.has(alert.id)) continue;
    announced.add(alert.id);
    void notifyLinkedPhoneAlert(alert.name);
  }
  if (!circle) {
    pushTokenSaved = false;
  } else if (!pushTokenSaved) {
    pushTokenSaved = true;
    void savePushToken();
  }
  if (myAlert(current)) void sendMyLocation();
}

async function savePushToken() {
  const token = await getPushToken();
  if (!token) return;
  const { error } = await supabase.rpc("save_push_token", { p_token: token });
  if (error) pushTokenSaved = false; // the next poll tries again
}

let locating = false;
async function sendMyLocation() {
  if (locating) return;
  locating = true;
  try {
    const loc = await getCurrentLiveLocation();
    if (loc) await supabase.rpc("move_circle_alert", { p_lat: loc.lat, p_lng: loc.lng });
  } finally {
    locating = false;
  }
}

async function sync() {
  try {
    if (!(await hasSession())) {
      setState(initial);
      return;
    }
    if (current.raising) {
      // Without a location at first: a GPS fix can take seconds and the alert must not wait.
      check(await supabase.rpc("raise_circle_alert", { p_lat: null, p_lng: null }));
      setState({ raising: false });
    }
    applyCircle(check(await supabase.rpc("circle_state")) as Circle | null);
  } catch {
    setState({ offline: true });
  }
}

let started = false;
export function startCircle() {
  if (started) return;
  started = true;
  const loop = () => enqueue(sync).finally(() => setTimeout(loop, POLL_MS));
  void loop();
}

export async function createCircleCode(name: string) {
  void requestNotificationPermissions();
  await enqueue(async () => {
    await connect();
    applyCircle(check(await supabase.rpc("create_circle_code", { p_name: name })) as Circle);
  });
}

export async function joinCircle(code: string, name: string) {
  void requestNotificationPermissions();
  await enqueue(async () => {
    await connect();
    applyCircle(check(await supabase.rpc("join_circle", { p_code: code, p_name: name })) as Circle);
  });
}

async function connect() {
  try {
    await ensureDbUser();
  } catch {
    throw new Error("Could not reach the server. Check your internet and try again.");
  }
}

export async function leaveCircle() {
  await enqueue(async () => {
    check(await supabase.rpc("leave_circle"));
    setState({ circle: null });
  });
}

// Keeps trying in the background until the server has it or the alert is ended.
export function raiseCircleAlert(): Promise<void> {
  setState({ raising: true });
  return enqueue(sync);
}

export async function endCircleAlert() {
  setState({ raising: false });
  await enqueue(async () => {
    if (!(await hasSession())) return;
    check(await supabase.rpc("end_circle_alert"));
    if (current.circle) {
      setState({ circle: { ...current.circle, alerts: current.circle.alerts.filter((a) => !a.mine) } });
    }
  });
}

export const formatCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

export function describeAlertLocation(alert: CircleAlert): string {
  if (!alert.located_at) return "Waiting for the phone's location.";
  const seconds = Math.max(0, Math.round((Date.now() - Date.parse(alert.located_at)) / 1000));
  const age = seconds < 60 ? "less than a minute ago" : `${Math.round(seconds / 60)} min ago`;
  return `Location sent ${age}.`;
}
