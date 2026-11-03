// Safe Journey Local & Push Notification Service
// Handles local reminder alerts, check-in prompts, grace-period warnings, and cancellation.

const isWeb = typeof window !== "undefined" && typeof document !== "undefined";

let NotificationsModule: typeof import("expo-notifications") | null = null;

async function getExpoNotifications() {
  if (isWeb) return null;
  if (NotificationsModule) return NotificationsModule;
  try {
    const mod = await import("expo-notifications");
    // Configure default handler so alerts display in foreground
    mod.setNotificationHandler({
      handleNotification: async () =>
        ({
          shouldShowAlert: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
          shouldShowBanner: true,
          shouldShowList: true,
        } as any),
    });
    NotificationsModule = mod;
    return NotificationsModule;
  } catch (err) {
    console.warn("expo-notifications native module not available:", err);
    return null;
  }
}

export async function requestNotificationPermissions(): Promise<boolean> {
  if (isWeb) {
    if (typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "granted") return true;
      const res = await Notification.requestPermission();
      return res === "granted";
    }
    return false;
  }

  const Notifications = await getExpoNotifications();
  if (!Notifications) return false;

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;
  if (existingStatus !== "granted") {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  return finalStatus === "granted";
}

// Scheduled notification IDs for active journey
let scheduledReminderId: string | null = null;
let scheduledCheckInId: string | null = null;

export async function scheduleJourneyNotifications(params: {
  journeyId: string;
  destinationName: string;
  expectedArrivalAt: Date;
  gracePeriodMinutes: number;
}) {
  await cancelJourneyNotifications();

  const now = Date.now();
  const arrivalMs = params.expectedArrivalAt.getTime();
  const secondsUntilArrival = Math.max(1, Math.round((arrivalMs - now) / 1000));

  // 1. Web fallback
  if (isWeb) {
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      new Notification("Safe Journey Started", {
        body: `Monitoring path to ${params.destinationName}. Expected arrival: ${params.expectedArrivalAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`,
        icon: "/favicon.ico",
      });
    }
    return;
  }

  const Notifications = await getExpoNotifications();
  if (!Notifications) return;

  try {
    // A. Immediate confirmation that journey is monitored
    await Notifications.scheduleNotificationAsync({
      content: {
        title: "🛡️ Safe Journey Active",
        body: `Guarding your route to ${params.destinationName}. Dead Man's Switch is armed.`,
        sound: true,
      },
      trigger: null, // send immediately
    });

    // B. Check-In Arrival prompt exactly at expected arrival
    scheduledCheckInId = await Notifications.scheduleNotificationAsync({
      content: {
        title: "⏰ Have you reached safely?",
        body: `Expected arrival at ${params.destinationName} reached. Tap "Yes, I'm OK" within ${params.gracePeriodMinutes} mins to prevent automatic emergency escalation!`,
        sound: true,
        priority: Notifications.AndroidNotificationPriority?.MAX ?? "max",
        data: { journeyId: params.journeyId, type: "check_in" },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes?.TIME_INTERVAL ?? "timeInterval",
        seconds: secondsUntilArrival,
      } as any,
    });
  } catch (err) {
    console.warn("Failed to schedule native notifications:", err);
  }
}

export async function triggerArrivalPromptNotification(destinationName: string, gracePeriodMinutes: number) {
  if (isWeb) {
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      new Notification("⏰ Have you reached safely?", {
        body: `Expected arrival at ${destinationName} reached. Confirm within ${gracePeriodMinutes}m to avoid SOS escalation.`,
        icon: "/favicon.ico",
      });
    }
    return;
  }

  const Notifications = await getExpoNotifications();
  if (!Notifications) return;

  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: "⏰ Have you reached safely?",
        body: `Please confirm safe arrival at ${destinationName}. You have a ${gracePeriodMinutes}-min grace period before emergency contacts are alerted.`,
        sound: true,
        priority: Notifications.AndroidNotificationPriority?.MAX ?? "max",
      },
      trigger: null,
    });
  } catch (err) {
    console.warn("Error firing arrival notification:", err);
  }
}

export async function triggerGraceWarningNotification(remainingMinutes: number) {
  if (isWeb) {
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      new Notification("⚠️ Grace Period Expiring Soon", {
        body: `${remainingMinutes} min(s) remaining! Please confirm you are safe or emergency contacts will be dispatched.`,
      });
    }
    return;
  }

  const Notifications = await getExpoNotifications();
  if (!Notifications) return;

  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: "⚠️ Dead Man's Switch Warning",
        body: `${remainingMinutes} minute(s) remaining before automatic emergency escalation! Tap to confirm you are safe.`,
        sound: true,
        priority: Notifications.AndroidNotificationPriority?.MAX ?? "max",
      },
      trigger: null,
    });
  } catch (err) {
    console.warn("Error firing grace warning:", err);
  }
}

export async function triggerEmergencyEscalatedNotification(destinationName: string) {
  if (isWeb) {
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      new Notification("🚨 Emergency Alert Dispatched", {
        body: `Dead Man's Switch triggered. Emergency contacts notified with your last known location.`,
      });
    }
    return;
  }

  const Notifications = await getExpoNotifications();
  if (!Notifications) return;

  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: "🚨 Emergency Alert Dispatched",
        body: `Grace period expired for journey to ${destinationName}. Emergency contacts have been sent your live location and distress details.`,
        sound: true,
        priority: Notifications.AndroidNotificationPriority?.MAX ?? "max",
      },
      trigger: null,
    });
  } catch (err) {
    console.warn("Error firing escalated notification:", err);
  }
}

export async function cancelJourneyNotifications() {
  const Notifications = await getExpoNotifications();
  if (!Notifications) return;

  try {
    if (scheduledReminderId) {
      await Notifications.cancelScheduledNotificationAsync(scheduledReminderId);
      scheduledReminderId = null;
    }
    if (scheduledCheckInId) {
      await Notifications.cancelScheduledNotificationAsync(scheduledCheckInId);
      scheduledCheckInId = null;
    }
    await Notifications.cancelAllScheduledNotificationsAsync();
  } catch (err) {
    console.warn("Error cancelling notifications:", err);
  }
}
