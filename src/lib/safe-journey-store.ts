// Unified Safe Journey Store & Controller
// Manages the Dead Man's Switch journey lifecycle, real-time sync, local persistence, and emergency triggers.

import { isMyAlertOn } from "./circle-store";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { logout, recordSos, updateMyLocation } from "./secureway-store";
import { ensureDbUser } from "./db-user";
import { toE164 } from "./phone";
import {
  scheduleJourneyNotifications,
  triggerArrivalPromptNotification,
  triggerGraceWarningNotification,
  triggerEmergencyEscalatedNotification,
  cancelJourneyNotifications,
} from "./safe-journey-notifications";
import {
  isLocalJourneyId,
  newLocalJourneyId,
  startJourneyLocationTracking,
  stopJourneyLocationTracking,
} from "./safe-journey-location";

export type SafeJourneyStatus =
  | "active"
  | "awaiting_confirmation"
  | "grace_period"
  | "emergency"
  | "completed"
  | "cancelled";

export type SafeJourney = {
  id: string;
  userId: string;
  startName: string;
  startLat: number;
  startLng: number;
  destinationName: string;
  destinationLat: number;
  destinationLng: number;
  routeGeometry?: [number, number][]; // [lng, lat]
  expectedArrivalAt: string; // ISO
  estimatedDurationMinutes: number;
  gracePeriodMinutes: number; // 3, 5, 10, 15
  escalationAt: string; // ISO
  lastKnownLat: number;
  lastKnownLng: number;
  lastLocationUpdatedAt: string;
  shareLiveLocation: boolean;
  emergencyContactIds: string[];
  status: SafeJourneyStatus;
  emergencyTriggeredAt?: string | null;
  emergencyAcknowledgedAt?: string | null;
  emergencyAcknowledgedBy?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type LocationBreadcrumb = {
  id?: string;
  journeyId: string;
  lat: number;
  lng: number;
  recordedAt: string;
};

export type JourneyAlert = {
  contactName: string;
  status: "pending" | "sending" | "sent" | "failed" | "cancelled";
};

type JourneyState = {
  activeJourney: SafeJourney | null;
  breadcrumbs: LocationBreadcrumb[];
  recentJourneys: SafeJourney[];
  alerts: JourneyAlert[]; // delivery status of the active journey's emergency messages
  loading: boolean;
};

const INITIAL_STATE: JourneyState = {
  activeJourney: null,
  breadcrumbs: [],
  recentJourneys: [],
  alerts: [],
  loading: false,
};

let currentJourneyState: JourneyState = INITIAL_STATE;
const journeySubscribers = new Set<(s: JourneyState) => void>();

function setJourneyState(updater: (s: JourneyState) => JourneyState) {
  currentJourneyState = updater(currentJourneyState);
  journeySubscribers.forEach((cb) => cb(currentJourneyState));
  void persistActiveJourney(currentJourneyState.activeJourney);
}

const JOURNEY_STORAGE_KEY = "secureway_active_safe_journey";
const isWeb = typeof window !== "undefined" && typeof document !== "undefined";

async function persistActiveJourney(journey: SafeJourney | null) {
  try {
    const val = journey ? JSON.stringify(journey) : null;
    if (isWeb) {
      if (val) localStorage.setItem(JOURNEY_STORAGE_KEY, val);
      else localStorage.removeItem(JOURNEY_STORAGE_KEY);
    } else {
      const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
      if (val) await AsyncStorage.setItem(JOURNEY_STORAGE_KEY, val);
      else await AsyncStorage.removeItem(JOURNEY_STORAGE_KEY);
    }
  } catch {}
}

async function loadPersistedJourney(): Promise<SafeJourney | null> {
  try {
    let item: string | null = null;
    if (isWeb) {
      item = localStorage.getItem(JOURNEY_STORAGE_KEY);
    } else {
      const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
      item = await AsyncStorage.getItem(JOURNEY_STORAGE_KEY);
    }
    if (item) {
      const parsed = JSON.parse(item);
      // Only return if not already finished
      if (parsed.status !== "completed" && parsed.status !== "cancelled") {
        return parsed;
      }
    }
  } catch {}
  return null;
}

// Convert DB row to frontend object
function mapDbToJourney(row: any): SafeJourney {
  return {
    id: row.id,
    userId: row.user_id,
    startName: row.start_name,
    startLat: row.start_lat,
    startLng: row.start_lng,
    destinationName: row.destination_name,
    destinationLat: row.destination_lat,
    destinationLng: row.destination_lng,
    routeGeometry: Array.isArray(row.route_geometry) ? row.route_geometry : [],
    expectedArrivalAt: row.expected_arrival_at,
    estimatedDurationMinutes: row.estimated_duration_minutes ?? 30,
    gracePeriodMinutes: row.grace_period_minutes ?? 5,
    escalationAt: row.escalation_at,
    lastKnownLat: row.last_known_lat,
    lastKnownLng: row.last_known_lng,
    lastLocationUpdatedAt: row.last_location_updated_at,
    shareLiveLocation: row.share_live_location ?? true,
    emergencyContactIds: row.emergency_contact_ids ?? [],
    status: row.status as SafeJourneyStatus,
    emergencyTriggeredAt: row.emergency_triggered_at,
    emergencyAcknowledgedAt: row.emergency_acknowledged_at,
    emergencyAcknowledgedBy: row.emergency_acknowledged_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// =================== ACTIONS ===================

export interface CreateJourneyInput {
  user: { id: string; name: string; phone: string };
  startName: string;
  startLat: number;
  startLng: number;
  destinationName: string;
  destinationLat: number;
  destinationLng: number;
  routeGeometry?: [number, number][];
  estimatedDurationMinutes: number;
  gracePeriodMinutes: number;
  emergencyContacts: { id: string; name: string; phone: string }[];
  shareLiveLocation: boolean;
}

// Saves the journey on the server, which then watches the deadline on its own.
async function saveJourneyOnServer(
  journey: SafeJourney,
  input: CreateJourneyInput,
  guardians: { name: string; phone: string }[]
): Promise<SafeJourney> {
  const userId = await ensureDbUser();

  const { error: profileError } = await supabase
    .from("profiles")
    .upsert({ id: userId, name: input.user.name, phone: input.user.phone });
  if (profileError) throw new Error(profileError.message);

  const { data, error } = await supabase
    .from("safe_journeys")
    .insert({
      user_id: userId,
      start_name: journey.startName,
      start_lat: journey.startLat,
      start_lng: journey.startLng,
      destination_name: journey.destinationName,
      destination_lat: journey.destinationLat,
      destination_lng: journey.destinationLng,
      route_geometry: journey.routeGeometry,
      expected_arrival_at: journey.expectedArrivalAt,
      estimated_duration_minutes: journey.estimatedDurationMinutes,
      grace_period_minutes: journey.gracePeriodMinutes,
      escalation_at: journey.escalationAt,
      last_known_lat: journey.startLat,
      last_known_lng: journey.startLng,
      last_location_updated_at: journey.lastLocationUpdatedAt,
      share_live_location: journey.shareLiveLocation,
      emergency_contact_ids: journey.emergencyContactIds,
      emergency_contacts: guardians,
      status: "active",
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return mapDbToJourney(data);
}

export async function startSafeJourney(input: CreateJourneyInput): Promise<SafeJourney> {
  const guardians = input.emergencyContacts.map((c) => {
    const phone = toE164(c.phone);
    if (!phone) throw new Error(`${c.name}'s phone number is not valid: ${c.phone}`);
    return { name: c.name, phone };
  });

  const now = new Date();
  const arrivalTime = new Date(now.getTime() + input.estimatedDurationMinutes * 60 * 1000);
  const escalationTime = new Date(arrivalTime.getTime() + input.gracePeriodMinutes * 60 * 1000);

  let journey: SafeJourney = {
    id: newLocalJourneyId(),
    userId: input.user.id,
    startName: input.startName,
    startLat: input.startLat,
    startLng: input.startLng,
    destinationName: input.destinationName,
    destinationLat: input.destinationLat,
    destinationLng: input.destinationLng,
    routeGeometry: input.routeGeometry || [],
    expectedArrivalAt: arrivalTime.toISOString(),
    estimatedDurationMinutes: input.estimatedDurationMinutes,
    gracePeriodMinutes: input.gracePeriodMinutes,
    escalationAt: escalationTime.toISOString(),
    lastKnownLat: input.startLat,
    lastKnownLng: input.startLng,
    lastLocationUpdatedAt: now.toISOString(),
    shareLiveLocation: input.shareLiveLocation,
    emergencyContactIds: input.emergencyContacts.map((c) => c.id),
    status: "active",
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  // 1. Save on the server first: location tracking needs the server's journey id.
  // Without a server the journey still runs as a local timer, and the UI says so.
  try {
    journey = await saveJourneyOnServer(journey, input, guardians);
  } catch (err) {
    console.warn("Journey is not saved on the server; automatic alerts are off:", err);
  }

  setJourneyState((s) => ({
    ...s,
    activeJourney: journey,
    alerts: [],
    breadcrumbs: [{ journeyId: journey.id, lat: input.startLat, lng: input.startLng, recordedAt: now.toISOString() }],
  }));

  // 2. Schedule local reminder & arrival check-in notifications
  void scheduleJourneyNotifications({
    journeyId: journey.id,
    destinationName: input.destinationName,
    expectedArrivalAt: arrivalTime,
    gracePeriodMinutes: input.gracePeriodMinutes,
  });

  // 3. Start background location tracking
  void startJourneyLocationTracking(journey.id, (coords) => {
    setJourneyState((s) => {
      if (!s.activeJourney || s.activeJourney.id !== journey.id) return s;
      return {
        ...s,
        activeJourney: {
          ...s.activeJourney,
          lastKnownLat: coords.lat,
          lastKnownLng: coords.lng,
          lastLocationUpdatedAt: new Date().toISOString(),
        },
        breadcrumbs: [
          ...s.breadcrumbs,
          { journeyId: journey.id, lat: coords.lat, lng: coords.lng, recordedAt: new Date().toISOString() },
        ],
      };
    });
    void updateMyLocation(coords.lat, coords.lng);
  });

  return journey;
}

// User confirms "YES, I'M SAFE" / "I'VE ARRIVED SAFELY"
// Throws if the server cannot be told: it would still alert the guardians, so the journey
// must stay on screen for another try.
export async function confirmSafeArrival(journeyId: string): Promise<void> {
  const current = currentJourneyState.activeJourney;

  if (current && !isLocalJourneyId(journeyId)) {
    const { error } = await supabase.rpc("confirm_safe_arrival", {
      p_journey_id: journeyId,
      p_user_id: current.userId,
    });
    if (error) {
      console.warn("confirm_safe_arrival failed:", error.message);
      throw new Error("Could not reach the server. Your contacts may still be alerted. Please try again.");
    }
  }

  finishLocalJourney(journeyId, "completed");
}

function finishLocalJourney(journeyId: string, status: "completed" | "cancelled") {
  setJourneyState((s) => {
    if (!s.activeJourney || s.activeJourney.id !== journeyId) return s;
    return {
      ...s,
      activeJourney: null,
      alerts: [],
      recentJourneys: [{ ...s.activeJourney, status }, ...s.recentJourneys],
    };
  });
  void stopJourneyLocationTracking();
  void cancelJourneyNotifications();
}

// User extends journey (+5m, +10m, +15m, +30m)
export async function extendSafeJourney(journeyId: string, additionalMinutes: number): Promise<string> {
  const active = currentJourneyState.activeJourney;
  if (!active) throw new Error("No active journey to extend");

  const currentExpected = new Date(active.expectedArrivalAt);
  const baseTime = currentExpected.getTime() > Date.now() ? currentExpected.getTime() : Date.now();
  const newArrival = new Date(baseTime + additionalMinutes * 60 * 1000);
  const newEscalation = new Date(newArrival.getTime() + active.gracePeriodMinutes * 60 * 1000);

  // 1. Server first: if it keeps the old deadline, the user must know
  if (!isLocalJourneyId(journeyId)) {
    const { error } = await supabase.rpc("extend_safe_journey", {
      p_journey_id: journeyId,
      p_user_id: active.userId,
      p_additional_minutes: additionalMinutes,
    });
    if (error) {
      console.warn("extend_safe_journey failed:", error.message);
      throw new Error("Could not extend the journey. The old deadline still counts. Please try again.");
    }
  }

  // 2. Update local state
  setJourneyState((s) => {
    if (!s.activeJourney || s.activeJourney.id !== journeyId) return s;
    return {
      ...s,
      activeJourney: {
        ...s.activeJourney,
        expectedArrivalAt: newArrival.toISOString(),
        escalationAt: newEscalation.toISOString(),
        status: "active",
        updatedAt: new Date().toISOString(),
      },
    };
  });

  // 3. Reschedule notification reminders
  void scheduleJourneyNotifications({
    journeyId: active.id,
    destinationName: active.destinationName,
    expectedArrivalAt: newArrival,
    gracePeriodMinutes: active.gracePeriodMinutes,
  });

  return newArrival.toISOString();
}

// User presses "I NEED HELP" / Immediate SOS Trigger
// Throws if the server cannot send the alerts, so the user knows to call for help directly.
export async function triggerJourneyEmergency(journeyId: string): Promise<void> {
  const active = currentJourneyState.activeJourney;
  const lat = active?.lastKnownLat || 12.9716;
  const lng = active?.lastKnownLng || 77.5946;

  // 1. Immediately flip local status to emergency
  setJourneyState((s) => {
    if (!s.activeJourney || s.activeJourney.id !== journeyId) return s;
    return {
      ...s,
      activeJourney: {
        ...s.activeJourney,
        status: "emergency",
        emergencyTriggeredAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    };
  });

  // 2. Trigger primary SecureWay SOS
  void recordSos(lat, lng);
  void triggerEmergencyEscalatedNotification(active?.destinationName || "Destination");

  // 3. Server queues the messages to guardians
  if (active && !isLocalJourneyId(journeyId)) {
    const { data, error } = await supabase.rpc("trigger_journey_emergency", {
      p_journey_id: journeyId,
      p_user_id: active.userId,
    });
    if (data && !error) return;
    console.warn("trigger_journey_emergency failed:", error?.message);
  }
  throw new Error("Your contacts could NOT be alerted automatically. Call 112 or a contact now.");
}

// User cancels journey voluntarily
export async function cancelSafeJourney(journeyId: string): Promise<void> {
  if (!isLocalJourneyId(journeyId)) {
    const { error } = await supabase
      .from("safe_journeys")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", journeyId);
    if (error) {
      console.warn("Cancel journey failed:", error.message);
      throw new Error("Could not reach the server. The journey is still being watched. Please try again.");
    }
  }
  finishLocalJourney(journeyId, "cancelled");
}

// Signing out drops the session that can check in, so a running journey would always end
// in a false alarm. It has to be finished first.
export async function logoutUnlessJourneyActive(): Promise<void> {
  if (currentJourneyState.activeJourney || (await loadPersistedJourney())) {
    throw new Error("A Safe Journey is still running. Check in or cancel it before you sign out.");
  }
  if (isMyAlertOn()) {
    throw new Error("Your SOS alert is still on. Clear it before you sign out.");
  }
  await logout();
}

// Guardian acknowledges emergency
export async function acknowledgeJourneyEmergency(
  journeyId: string,
  guardianName: string
): Promise<boolean> {
  setJourneyState((s) => {
    if (!s.activeJourney || s.activeJourney.id !== journeyId) return s;
    return {
      ...s,
      activeJourney: {
        ...s.activeJourney,
        emergencyAcknowledgedAt: new Date().toISOString(),
        emergencyAcknowledgedBy: guardianName,
      },
    };
  });

  try {
    await supabase.rpc("acknowledge_journey_emergency", {
      p_journey_id: journeyId,
      p_guardian_name: guardianName,
    });
    return true;
  } catch (err) {
    console.warn("Acknowledge emergency note:", err);
    return true;
  }
}

// The server checks deadlines every 10 seconds, so for the same deadline the local clock
// may already be further along. Never step back, or the prompts would fire again and again.
const STATUS_ORDER: SafeJourneyStatus[] = ["active", "awaiting_confirmation", "grace_period", "emergency"];
export function mergeServerJourney(local: SafeJourney, server: SafeJourney): SafeJourney {
  const sameDeadline =
    new Date(local.expectedArrivalAt).getTime() === new Date(server.expectedArrivalAt).getTime();
  const localIsAhead = STATUS_ORDER.indexOf(local.status) > STATUS_ORDER.indexOf(server.status);
  return sameDeadline && localIsAhead ? { ...server, status: local.status } : server;
}

function applyServerJourney(server: SafeJourney) {
  if (server.status === "completed" || server.status === "cancelled") {
    finishLocalJourney(server.id, server.status);
    return;
  }
  setJourneyState((s) =>
    s.activeJourney?.id === server.id
      ? { ...s, activeJourney: mergeServerJourney(s.activeJourney, server) }
      : s
  );
}

const SERVER_POLL_MS = 5000;
let lastServerPoll = 0;

// Sync active journey with Supabase & check real-time deadlines
export async function syncActiveJourneyStatus() {
  const active = currentJourneyState.activeJourney;
  if (!active) return;

  const now = Date.now();
  const arrivalMs = new Date(active.expectedArrivalAt).getTime();
  const escalationMs = new Date(active.escalationAt).getTime();

  // If local clock crossed deadlines and status hasn't updated yet:
  if (active.status === "active" && now >= arrivalMs) {
    if (now >= escalationMs) {
      // Escalated to emergency
      setJourneyState((s) => ({
        ...s,
        activeJourney: s.activeJourney
          ? { ...s.activeJourney, status: "emergency", emergencyTriggeredAt: new Date().toISOString() }
          : null,
      }));
      void triggerEmergencyEscalatedNotification(active.destinationName);
    } else {
      // Entered awaiting confirmation / grace period
      setJourneyState((s) => ({
        ...s,
        activeJourney: s.activeJourney
          ? { ...s.activeJourney, status: "awaiting_confirmation" }
          : null,
      }));
      void triggerArrivalPromptNotification(active.destinationName, active.gracePeriodMinutes);
    }
  } else if (active.status === "awaiting_confirmation" && now >= escalationMs) {
    setJourneyState((s) => ({
      ...s,
      activeJourney: s.activeJourney
        ? { ...s.activeJourney, status: "emergency", emergencyTriggeredAt: new Date().toISOString() }
        : null,
    }));
    void triggerEmergencyEscalatedNotification(active.destinationName);
  }

  // Poll Supabase to verify server-side state (Realtime covers most changes)
  if (isLocalJourneyId(active.id) || now - lastServerPoll < SERVER_POLL_MS) return;
  lastServerPoll = now;
  try {
    const { data } = await supabase.from("safe_journeys").select("*").eq("id", active.id).maybeSingle();
    if (data) applyServerJourney(mapDbToJourney(data));

    if (currentJourneyState.activeJourney?.status === "emergency") {
      const { data: alerts } = await supabase
        .from("journey_alerts")
        .select("contact_name, status")
        .eq("journey_id", active.id)
        .order("created_at");
      if (alerts) {
        setJourneyState((s) => ({
          ...s,
          alerts: alerts.map((a) => ({
            contactName: a.contact_name,
            status: a.status as JourneyAlert["status"],
          })),
        }));
      }
    }
  } catch (err) {
    console.warn("Journey status poll failed:", err);
  }
}

// Bootstrap hook for initializing store & Realtime channels
let realtimeChannel: any = null;

export async function bootstrapSafeJourneyStore() {
  // 1. Rehydrate persisted journey from local storage
  const persisted = await loadPersistedJourney();
  if (persisted && !currentJourneyState.activeJourney) {
    setJourneyState((s) => ({ ...s, activeJourney: persisted }));
    // Resume location tracking if active
    if (persisted.status === "active" || persisted.status === "awaiting_confirmation") {
      void startJourneyLocationTracking(persisted.id);
    }
  }

  // 2. Supabase Realtime Subscription for live journey updates
  if (realtimeChannel) {
    try {
      supabase.removeChannel(realtimeChannel);
    } catch {}
    realtimeChannel = null;
  }

  try {
    realtimeChannel = supabase
      .channel("public:safe_journeys")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "safe_journeys" },
        (payload: any) => {
          const updatedRow = payload.new;
          if (!updatedRow) return;

          if (currentJourneyState.activeJourney?.id === updatedRow.id) {
            applyServerJourney(mapDbToJourney(updatedRow));
          }
        }
      )
      .subscribe();
  } catch (err) {
    console.warn("Realtime channel subscription note:", err);
  }

  // Initial sync check
  void syncActiveJourneyStatus();
}

// React Hook for Safe Journey state
export function useSafeJourney() {
  const [state, setLocal] = useState<JourneyState>(currentJourneyState);

  useEffect(() => {
    journeySubscribers.add(setLocal);
    setLocal(currentJourneyState);
    return () => {
      journeySubscribers.delete(setLocal);
    };
  }, []);

  // Periodic clock check for countdowns and deadline triggers
  useEffect(() => {
    if (!state.activeJourney) return;

    const interval = setInterval(() => {
      void syncActiveJourneyStatus();
    }, 1000);

    return () => clearInterval(interval);
  }, [state.activeJourney?.id, state.activeJourney?.status]);

  const active = state.activeJourney;

  // Compute remaining seconds
  let remainingSeconds = 0;
  let graceRemainingSeconds = 0;
  let progressRatio = 0;

  if (active) {
    const now = Date.now();
    const createdMs = new Date(active.createdAt).getTime();
    const arrivalMs = new Date(active.expectedArrivalAt).getTime();
    const escalationMs = new Date(active.escalationAt).getTime();

    const totalDurationMs = Math.max(1000, arrivalMs - createdMs);
    const elapsedMs = now - createdMs;

    progressRatio = Math.min(1, Math.max(0, elapsedMs / totalDurationMs));

    remainingSeconds = Math.max(0, Math.round((arrivalMs - now) / 1000));
    graceRemainingSeconds = Math.max(0, Math.round((escalationMs - now) / 1000));
  }

  return {
    ...state,
    // False when the server never got this journey: nobody will be alerted automatically.
    isServerWatched: !!active && !isLocalJourneyId(active.id),
    remainingSeconds,
    graceRemainingSeconds,
    progressRatio,
    isAwaitingConfirmation: active?.status === "awaiting_confirmation",
    isGracePeriod: active?.status === "grace_period" || (active?.status === "awaiting_confirmation" && remainingSeconds <= 0),
    isEmergency: active?.status === "emergency",
    isActive: active?.status === "active",
  };
}

