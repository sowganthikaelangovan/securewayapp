// Unified Safe Journey Store & Controller
// Manages the Dead Man's Switch journey lifecycle, real-time sync, local persistence, and emergency triggers.

import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { recordSos, updateMyLocation } from "./secureway-store";
import {
  scheduleJourneyNotifications,
  triggerArrivalPromptNotification,
  triggerGraceWarningNotification,
  triggerEmergencyEscalatedNotification,
  cancelJourneyNotifications,
} from "./safe-journey-notifications";
import {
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

type JourneyState = {
  activeJourney: SafeJourney | null;
  breadcrumbs: LocationBreadcrumb[];
  recentJourneys: SafeJourney[];
  loading: boolean;
};

const INITIAL_STATE: JourneyState = {
  activeJourney: null,
  breadcrumbs: [],
  recentJourneys: [],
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
  userId: string;
  startName: string;
  startLat: number;
  startLng: number;
  destinationName: string;
  destinationLat: number;
  destinationLng: number;
  routeGeometry?: [number, number][];
  estimatedDurationMinutes: number;
  gracePeriodMinutes: number;
  emergencyContactIds: string[];
  shareLiveLocation: boolean;
}

export async function startSafeJourney(input: CreateJourneyInput): Promise<SafeJourney> {
  const now = new Date();
  const arrivalTime = new Date(now.getTime() + input.estimatedDurationMinutes * 60 * 1000);
  const escalationTime = new Date(arrivalTime.getTime() + input.gracePeriodMinutes * 60 * 1000);

  const newJourney: SafeJourney = {
    id: "journey-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7),
    userId: input.userId,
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
    emergencyContactIds: input.emergencyContactIds,
    status: "active",
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  // 1. Instantly update local state so UI transitions with zero latency
  setJourneyState((s) => ({
    ...s,
    activeJourney: newJourney,
    breadcrumbs: [{ journeyId: newJourney.id, lat: input.startLat, lng: input.startLng, recordedAt: now.toISOString() }],
  }));

  // 2. Schedule local reminder & arrival check-in notifications
  void scheduleJourneyNotifications({
    journeyId: newJourney.id,
    destinationName: input.destinationName,
    expectedArrivalAt: arrivalTime,
    gracePeriodMinutes: input.gracePeriodMinutes,
  });

  // 3. Start background location tracking
  void startJourneyLocationTracking(newJourney.id, (coords) => {
    setJourneyState((s) => {
      if (!s.activeJourney || s.activeJourney.id !== newJourney.id) return s;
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
          { journeyId: newJourney.id, lat: coords.lat, lng: coords.lng, recordedAt: new Date().toISOString() },
        ],
      };
    });
    void updateMyLocation(coords.lat, coords.lng);
  });

  // 4. Persist to Supabase if valid user
  if (input.userId && !input.userId.startsWith("guest-")) {
    try {
      const { data, error } = await supabase
        .from("safe_journeys")
        .insert({
          user_id: input.userId,
          start_name: input.startName,
          start_lat: input.startLat,
          start_lng: input.startLng,
          destination_name: input.destinationName,
          destination_lat: input.destinationLat,
          destination_lng: input.destinationLng,
          route_geometry: input.routeGeometry as any,
          expected_arrival_at: arrivalTime.toISOString(),
          estimated_duration_minutes: input.estimatedDurationMinutes,
          grace_period_minutes: input.gracePeriodMinutes,
          escalation_at: escalationTime.toISOString(),
          last_known_lat: input.startLat,
          last_known_lng: input.startLng,
          last_location_updated_at: now.toISOString(),
          share_live_location: input.shareLiveLocation,
          emergency_contact_ids: input.emergencyContactIds,
          status: "active",
        })
        .select()
        .single();

      if (data) {
        const persisted = mapDbToJourney(data);
        setJourneyState((s) => ({ ...s, activeJourney: persisted }));
        return persisted;
      }
      if (error) {
        console.warn("Supabase journey insert note:", error.message);
      }
    } catch (e) {
      console.warn("Supabase journey offline/sync note:", e);
    }
  }

  return newJourney;
}

// User confirms "YES, I'M SAFE" / "I'VE ARRIVED SAFELY"
export async function confirmSafeArrival(journeyId: string): Promise<boolean> {
  const current = currentJourneyState.activeJourney;

  // 1. Immediately update local state
  setJourneyState((s) => {
    if (!s.activeJourney || s.activeJourney.id !== journeyId) return s;
    const completed = { ...s.activeJourney, status: "completed" as SafeJourneyStatus };
    return {
      ...s,
      activeJourney: null,
      recentJourneys: [completed, ...s.recentJourneys],
    };
  });

  // 2. Stop tracking & cancel scheduled notifications
  void stopJourneyLocationTracking();
  void cancelJourneyNotifications();

  // 3. Supabase RPC / update
  try {
    const uid = current?.userId;
    if (uid && !uid.startsWith("guest-")) {
      await supabase.rpc("confirm_safe_arrival", {
        p_journey_id: journeyId,
        p_user_id: uid,
      });
    }
    return true;
  } catch (err) {
    console.warn("Supabase confirmSafeArrival note:", err);
    return true;
  }
}

// User extends journey (+5m, +10m, +15m, +30m)
export async function extendSafeJourney(journeyId: string, additionalMinutes: number): Promise<string> {
  const active = currentJourneyState.activeJourney;
  if (!active) throw new Error("No active journey to extend");

  const currentExpected = new Date(active.expectedArrivalAt);
  const baseTime = currentExpected.getTime() > Date.now() ? currentExpected.getTime() : Date.now();
  const newArrival = new Date(baseTime + additionalMinutes * 60 * 1000);
  const newEscalation = new Date(newArrival.getTime() + active.gracePeriodMinutes * 60 * 1000);

  // 1. Update local state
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

  // 2. Reschedule notification reminders
  void scheduleJourneyNotifications({
    journeyId: active.id,
    destinationName: active.destinationName,
    expectedArrivalAt: newArrival,
    gracePeriodMinutes: active.gracePeriodMinutes,
  });

  // 3. Supabase sync
  try {
    const uid = active.userId;
    if (uid && !uid.startsWith("guest-")) {
      await supabase.rpc("extend_safe_journey", {
        p_journey_id: journeyId,
        p_user_id: uid,
        p_additional_minutes: additionalMinutes,
      });
    }
  } catch (err) {
    console.warn("Supabase extendSafeJourney sync note:", err);
  }

  return newArrival.toISOString();
}

// User presses "I NEED HELP" / Immediate SOS Trigger
export async function triggerJourneyEmergency(journeyId: string): Promise<boolean> {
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

  // 3. Supabase RPC
  try {
    const uid = active?.userId;
    if (uid && !uid.startsWith("guest-")) {
      await supabase.rpc("trigger_journey_emergency", {
        p_journey_id: journeyId,
        p_user_id: uid,
      });
    }
    return true;
  } catch (err) {
    console.warn("Supabase triggerJourneyEmergency sync note:", err);
    return true;
  }
}

// User cancels journey voluntarily
export async function cancelSafeJourney(journeyId: string): Promise<boolean> {
  setJourneyState((s) => {
    if (!s.activeJourney || s.activeJourney.id !== journeyId) return s;
    return {
      ...s,
      activeJourney: null,
      recentJourneys: [{ ...s.activeJourney, status: "cancelled" }, ...s.recentJourneys],
    };
  });

  void stopJourneyLocationTracking();
  void cancelJourneyNotifications();

  try {
    await supabase
      .from("safe_journeys")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", journeyId);
  } catch (err) {
    console.warn("Supabase cancel journey note:", err);
  }

  return true;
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

  // Poll Supabase to verify server-side state
  if (active.id && !active.id.startsWith("journey-")) {
    try {
      const { data } = await supabase
        .from("safe_journeys")
        .select("*")
        .eq("id", active.id)
        .maybeSingle();

      if (data) {
        const fresh = mapDbToJourney(data);
        if (fresh.status === "completed" || fresh.status === "cancelled") {
          setJourneyState((s) => ({ ...s, activeJourney: null }));
          void stopJourneyLocationTracking();
          void cancelJourneyNotifications();
        } else {
          setJourneyState((s) => ({ ...s, activeJourney: fresh }));
        }
      }
    } catch {}
  }
}

// Bootstrap hook for initializing store & Realtime channels
let realtimeChannel: any = null;

export async function bootstrapSafeJourneyStore(userId?: string) {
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

          const updatedJourney = mapDbToJourney(updatedRow);
          const currentActive = currentJourneyState.activeJourney;

          if (currentActive && currentActive.id === updatedJourney.id) {
            if (updatedJourney.status === "completed" || updatedJourney.status === "cancelled") {
              setJourneyState((s) => ({ ...s, activeJourney: null }));
              void stopJourneyLocationTracking();
              void cancelJourneyNotifications();
            } else {
              setJourneyState((s) => ({ ...s, activeJourney: updatedJourney }));
            }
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
    remainingSeconds,
    graceRemainingSeconds,
    progressRatio,
    isAwaitingConfirmation: active?.status === "awaiting_confirmation",
    isGracePeriod: active?.status === "grace_period" || (active?.status === "awaiting_confirmation" && remainingSeconds <= 0),
    isEmergency: active?.status === "emergency",
    isActive: active?.status === "active",
  };
}

