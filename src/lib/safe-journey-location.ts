// Safe Journey Background & Offline Location Tracker
// Provides continuous background GPS tracking with local offline FIFO queueing and auto-resync to Supabase.

import { supabase } from "@/integrations/supabase/client";

const isWeb = typeof window !== "undefined" && typeof document !== "undefined";
const OFFLINE_QUEUE_KEY = "secureway_offline_location_queue";
export const SAFE_JOURNEY_LOCATION_TASK = "SAFE_JOURNEY_LOCATION_TASK";

// Journeys the server could not save keep a local id and are never synced.
const LOCAL_JOURNEY_PREFIX = "journey-";
export const newLocalJourneyId = () =>
  LOCAL_JOURNEY_PREFIX + Date.now() + "-" + Math.random().toString(36).substring(2, 7);
export const isLocalJourneyId = (id: string) => id.startsWith(LOCAL_JOURNEY_PREFIX);

type QueuedLocation = {
  journeyId: string;
  lat: number;
  lng: number;
  timestamp: string;
};

// Storage helper (AsyncStorage for mobile, localStorage for web)
async function getOfflineQueue(): Promise<QueuedLocation[]> {
  try {
    if (isWeb) {
      const data = localStorage.getItem(OFFLINE_QUEUE_KEY);
      return data ? JSON.parse(data) : [];
    } else {
      const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
      const data = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
      return data ? JSON.parse(data) : [];
    }
  } catch {
    return [];
  }
}

async function saveOfflineQueue(queue: QueuedLocation[]) {
  try {
    const serialized = JSON.stringify(queue.slice(-100)); // cap at 100 to prevent unbounded growth
    if (isWeb) {
      localStorage.setItem(OFFLINE_QUEUE_KEY, serialized);
    } else {
      const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
      await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, serialized);
    }
  } catch {
    // ignore
  }
}

// Push location update to Supabase, or queue locally if offline
export async function recordJourneyLocationPoint(journeyId: string, lat: number, lng: number) {
  if (isLocalJourneyId(journeyId)) return; // the server does not know this journey
  const timestamp = new Date().toISOString();

  try {
    // 1. Update last known coordinates on the journey record
    const { error: journeyError } = await supabase
      .from("safe_journeys")
      .update({
        last_known_lat: lat,
        last_known_lng: lng,
        last_location_updated_at: timestamp,
        updated_at: timestamp,
      })
      .eq("id", journeyId);

    // 2. Append to location logs for live breadcrumb tracking
    const { error: logError } = await supabase
      .from("journey_location_logs")
      .insert({
        journey_id: journeyId,
        lat,
        lng,
        recorded_at: timestamp,
      });

    if (journeyError || logError) {
      throw new Error(journeyError?.message || logError?.message || "Supabase write failed");
    }

    // If online write succeeded, attempt to flush any previously queued offline points
    void flushOfflineLocationQueue();
  } catch (err) {
    console.warn("Location sync note (saving to offline queue):", err);
    const queue = await getOfflineQueue();
    queue.push({ journeyId, lat, lng, timestamp });
    await saveOfflineQueue(queue);
  }
}

// Flush pending offline breadcrumbs to Supabase
export async function flushOfflineLocationQueue() {
  // One local id would make the server reject the whole batch.
  const queue = (await getOfflineQueue()).filter((p) => !isLocalJourneyId(p.journeyId));
  if (queue.length === 0) return;

  const pointsToSync = [...queue];
  try {
    // Bulk insert location breadcrumbs
    const { error } = await supabase.from("journey_location_logs").insert(
      pointsToSync.map((p) => ({
        journey_id: p.journeyId,
        lat: p.lat,
        lng: p.lng,
        recorded_at: p.timestamp,
      }))
    );

    if (!error) {
      // Clear flushed queue
      await saveOfflineQueue([]);
      console.log(`Successfully flushed ${pointsToSync.length} offline location points.`);
    }
  } catch (err) {
    console.warn("Failed to flush offline location queue:", err);
  }
}

// Active watchers & tracking state
let activeJourneyId: string | null = null;
let foregroundSubscription: any = null;
let webWatchId: number | null = null;

// Initialize native background task if running on React Native
let taskRegistered = false;
async function registerNativeBackgroundTask() {
  if (isWeb || taskRegistered) return;
  try {
    const TaskManager = await import("expo-task-manager");
    if (!TaskManager.isTaskDefined(SAFE_JOURNEY_LOCATION_TASK)) {
      TaskManager.defineTask(SAFE_JOURNEY_LOCATION_TASK, async ({ data, error }: any) => {
        if (error) {
          console.warn("Background location task error:", error);
          return;
        }
        if (data && data.locations && data.locations.length > 0 && activeJourneyId) {
          const loc = data.locations[data.locations.length - 1];
          await recordJourneyLocationPoint(
            activeJourneyId,
            loc.coords.latitude,
            loc.coords.longitude
          );
        }
      });
      taskRegistered = true;
    }
  } catch (err) {
    console.warn("TaskManager background registration note:", err);
  }
}

export async function startJourneyLocationTracking(
  journeyId: string,
  onLocationUpdate?: (coords: { lat: number; lng: number }) => void
) {
  activeJourneyId = journeyId;

  // 1. Web Tracking
  if (isWeb) {
    if (typeof navigator !== "undefined" && navigator.geolocation) {
      if (webWatchId !== null) navigator.geolocation.clearWatch(webWatchId);
      webWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          void recordJourneyLocationPoint(journeyId, lat, lng);
          if (onLocationUpdate) onLocationUpdate({ lat, lng });
        },
        (err) => console.warn("Web geolocation watch warning:", err),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
      );
    }
    return;
  }

  // 2. React Native / Expo Native Tracking
  try {
    const Location = await import("expo-location");

    // A. Request foreground permission first
    const { status: fgStatus } = await Location.requestForegroundPermissionsAsync();
    if (fgStatus !== "granted") {
      console.warn("Foreground location permission not granted for Safe Journey tracking.");
      return;
    }

    // B. Start High-Accuracy Foreground Watcher
    if (foregroundSubscription) {
      foregroundSubscription.remove();
      foregroundSubscription = null;
    }
    foregroundSubscription = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.Highest,
        timeInterval: 5000,
        distanceInterval: 5,
      },
      (loc) => {
        const lat = loc.coords.latitude;
        const lng = loc.coords.longitude;
        void recordJourneyLocationPoint(journeyId, lat, lng);
        if (onLocationUpdate) onLocationUpdate({ lat, lng });
      }
    );

    // C. Best-effort Background Location Service
    try {
      await registerNativeBackgroundTask();
      const { status: bgStatus } = await Location.requestBackgroundPermissionsAsync();
      if (bgStatus === "granted") {
        const hasStarted = await Location.hasStartedLocationUpdatesAsync(
          SAFE_JOURNEY_LOCATION_TASK
        );
        if (!hasStarted) {
          await Location.startLocationUpdatesAsync(SAFE_JOURNEY_LOCATION_TASK, {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 15000,
            distanceInterval: 15,
            deferredUpdatesInterval: 30000,
            showsBackgroundLocationIndicator: true,
            foregroundService: {
              notificationTitle: "SecureWay Safe Journey Active",
              notificationBody: "Monitoring your path to ensure safe arrival.",
              notificationColor: "#0284c7",
            },
          });
        }
      }
    } catch (bgErr) {
      console.warn(
        "Background location updates could not be started (operating system restrictions):",
        bgErr
      );
    }
  } catch (err) {
    console.warn("Native location tracking initialization error:", err);
  }
}

export async function stopJourneyLocationTracking() {
  activeJourneyId = null;

  // 1. Web
  if (isWeb && webWatchId !== null) {
    navigator.geolocation.clearWatch(webWatchId);
    webWatchId = null;
  }

  // 2. Mobile Foreground Watcher
  if (foregroundSubscription) {
    try {
      foregroundSubscription.remove();
    } catch {}
    foregroundSubscription = null;
  }

  // 3. Mobile Background Service
  if (!isWeb) {
    try {
      const Location = await import("expo-location");
      const hasStarted = await Location.hasStartedLocationUpdatesAsync(
        SAFE_JOURNEY_LOCATION_TASK
      );
      if (hasStarted) {
        await Location.stopLocationUpdatesAsync(SAFE_JOURNEY_LOCATION_TASK);
      }
    } catch (err) {
      console.warn("Error stopping background location task:", err);
    }
  }

  // Final flush of any pending offline breadcrumbs
  void flushOfflineLocationQueue();
}

