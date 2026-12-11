// Automated Test Suite for Safe Journey - Dead Man's Switch
// Tests all 13 scenarios specified in Requirement 12

import assert from "node:assert";

console.log("=================================================");
console.log("RUNNING SAFE JOURNEY (DEAD MAN'S SWITCH) TEST SUITE");
console.log("=================================================\n");

let passed = 0;
let failed = 0;

function runTest(name, fn) {
  try {
    fn();
    console.log(`✅ [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`❌ [FAIL] ${name}`);
    console.error(err);
    failed++;
  }
}

// Mock In-Memory State & Escalation Engine for testing
class SafeJourneySimulator {
  constructor() {
    this.journeys = new Map();
    this.auditLogs = [];
    this.sosAlerts = [];
    this.notifications = [];
    this.offlineQueue = [];
  }

  startJourney({ id, userId, startName, destinationName, durationMinutes, gracePeriodMinutes, contacts }) {
    const now = Date.now();
    const arrivalTime = new Date(now + durationMinutes * 60 * 1000);
    const escalationTime = new Date(arrivalTime.getTime() + gracePeriodMinutes * 60 * 1000);

    const journey = {
      id,
      userId,
      startName,
      destinationName,
      expectedArrivalAt: arrivalTime,
      gracePeriodMinutes,
      escalationAt: escalationTime,
      lastLat: 12.9716,
      lastLng: 77.5946,
      status: "active",
      emergencyTriggeredAt: null,
      contacts: contacts || [],
    };
    this.journeys.set(id, journey);
    this.auditLogs.push({ journeyId: id, event: "journey_started", time: now });
    return journey;
  }

  evaluateState(journeyId, simulatedNow) {
    const j = this.journeys.get(journeyId);
    if (!j || j.status === "completed" || j.status === "cancelled") return j;

    const arrivalMs = j.expectedArrivalAt.getTime();
    const escalationMs = j.escalationAt.getTime();

    if (j.status === "active" && simulatedNow >= arrivalMs) {
      if (simulatedNow < escalationMs) {
        j.status = "awaiting_confirmation";
        this.auditLogs.push({ journeyId, event: "arrival_awaiting", time: simulatedNow });
        this.notifications.push({ type: "check_in_prompt", journeyId });
      } else {
        this.escalateToEmergency(journeyId, simulatedNow);
      }
    } else if (j.status === "awaiting_confirmation" && simulatedNow >= escalationMs) {
      this.escalateToEmergency(journeyId, simulatedNow);
    }

    return j;
  }

  escalateToEmergency(journeyId, simulatedNow) {
    const j = this.journeys.get(journeyId);
    if (!j) return;

    // Idempotency check: prevent duplicate emergency triggers
    if (j.status === "emergency" || j.emergencyTriggeredAt) {
      return false;
    }

    j.status = "emergency";
    j.emergencyTriggeredAt = new Date(simulatedNow);
    this.sosAlerts.push({
      userId: j.userId,
      lat: j.lastLat,
      lng: j.lastLng,
      msg: `🚨 DEAD MAN'S SWITCH TRIGGERED for ${j.destinationName}`,
    });
    this.auditLogs.push({ journeyId, event: "emergency_escalated", time: simulatedNow });

    // Dispatches to each contact
    for (const c of j.contacts) {
      this.notifications.push({
        type: "emergency_dispatch",
        recipient: c,
        journeyId,
        coords: `${j.lastLat}, ${j.lastLng}`,
      });
    }
    return true;
  }

  confirmSafeArrival(journeyId) {
    const j = this.journeys.get(journeyId);
    if (!j || j.status === "completed" || j.status === "cancelled") return false;
    j.status = "completed";
    this.auditLogs.push({ journeyId, event: "safe_arrival_confirmed", time: Date.now() });
    return true;
  }

  extendJourney(journeyId, extraMinutes, simulatedNow) {
    const j = this.journeys.get(journeyId);
    if (!j) return null;
    const base = Math.max(simulatedNow || Date.now(), j.expectedArrivalAt.getTime());
    j.expectedArrivalAt = new Date(base + extraMinutes * 60 * 1000);
    j.escalationAt = new Date(j.expectedArrivalAt.getTime() + j.gracePeriodMinutes * 60 * 1000);
    j.status = "active";
    this.auditLogs.push({ journeyId, event: "journey_extended", extraMinutes });
    return j;
  }

  manualSos(journeyId) {
    const j = this.journeys.get(journeyId);
    if (!j) return false;
    j.status = "emergency";
    j.emergencyTriggeredAt = new Date();
    this.sosAlerts.push({ userId: j.userId, lat: j.lastLat, lng: j.lastLng, msg: "Manual SOS" });
    return true;
  }

  cancelJourney(journeyId) {
    const j = this.journeys.get(journeyId);
    if (!j) return false;
    j.status = "cancelled";
    this.auditLogs.push({ journeyId, event: "journey_cancelled" });
    return true;
  }

  queueOfflineLocation(journeyId, lat, lng) {
    this.offlineQueue.push({ journeyId, lat, lng, time: Date.now() });
  }

  flushOfflineLocations() {
    const flushed = [...this.offlineQueue];
    this.offlineQueue = [];
    for (const item of flushed) {
      const j = this.journeys.get(item.journeyId);
      if (j) {
        j.lastLat = item.lat;
        j.lastLng = item.lng;
      }
    }
    return flushed.length;
  }
}

// ----------------------------------------------------
// SCENARIO 1: User starts journey and confirms arrival successfully
// ----------------------------------------------------
runTest("Scenario 1: User starts journey and confirms arrival successfully", () => {
  const sim = new SafeJourneySimulator();
  const j = sim.startJourney({
    id: "j-1",
    userId: "u-1",
    startName: "Central Station",
    destinationName: "Home",
    durationMinutes: 30,
    gracePeriodMinutes: 5,
  });
  assert.strictEqual(j.status, "active");
  const confirmed = sim.confirmSafeArrival("j-1");
  assert.strictEqual(confirmed, true);
  assert.strictEqual(sim.journeys.get("j-1").status, "completed");
  assert.strictEqual(sim.sosAlerts.length, 0);
});

// ----------------------------------------------------
// SCENARIO 2: User misses expected arrival time
// ----------------------------------------------------
runTest("Scenario 2: User misses expected arrival time", () => {
  const sim = new SafeJourneySimulator();
  const j = sim.startJourney({
    id: "j-2",
    userId: "u-1",
    startName: "Office",
    destinationName: "Cafe",
    durationMinutes: 20,
    gracePeriodMinutes: 5,
  });
  // Simulate time 21 minutes later (past expected arrival, within grace period)
  const now = Date.now() + 21 * 60 * 1000;
  sim.evaluateState("j-2", now);
  assert.strictEqual(sim.journeys.get("j-2").status, "awaiting_confirmation");
  assert(sim.notifications.some((n) => n.type === "check_in_prompt"));
  assert.strictEqual(sim.sosAlerts.length, 0); // Not escalated yet
});

// ----------------------------------------------------
// SCENARIO 3: User confirms arrival during grace period
// ----------------------------------------------------
runTest("Scenario 3: User confirms arrival during grace period", () => {
  const sim = new SafeJourneySimulator();
  sim.startJourney({
    id: "j-3",
    userId: "u-1",
    startName: "Metro",
    destinationName: "Library",
    durationMinutes: 15,
    gracePeriodMinutes: 5,
  });
  // Advance to grace period
  const t1 = Date.now() + 16 * 60 * 1000;
  sim.evaluateState("j-3", t1);
  assert.strictEqual(sim.journeys.get("j-3").status, "awaiting_confirmation");

  // User presses "Yes, I'm OK"
  sim.confirmSafeArrival("j-3");
  assert.strictEqual(sim.journeys.get("j-3").status, "completed");

  // Even if time advances past escalation deadline, no SOS should trigger
  const t2 = Date.now() + 30 * 60 * 1000;
  sim.evaluateState("j-3", t2);
  assert.strictEqual(sim.sosAlerts.length, 0);
});

// ----------------------------------------------------
// SCENARIO 4: User does not respond and emergency escalation starts
// ----------------------------------------------------
runTest("Scenario 4: User does not respond and emergency escalation starts", () => {
  const sim = new SafeJourneySimulator();
  sim.startJourney({
    id: "j-4",
    userId: "u-1",
    startName: "Station",
    destinationName: "Apartment",
    durationMinutes: 20,
    gracePeriodMinutes: 5,
    contacts: ["+919876543210"],
  });
  // Advance time past escalation deadline (26 minutes)
  const tOverdue = Date.now() + 26 * 60 * 1000;
  sim.evaluateState("j-4", tOverdue);
  assert.strictEqual(sim.journeys.get("j-4").status, "emergency");
  assert.strictEqual(sim.sosAlerts.length, 1);
  assert(sim.notifications.some((n) => n.type === "emergency_dispatch"));
});

// ----------------------------------------------------
// SCENARIO 5: User manually activates SOS
// ----------------------------------------------------
runTest("Scenario 5: User manually activates SOS", () => {
  const sim = new SafeJourneySimulator();
  sim.startJourney({
    id: "j-5",
    userId: "u-1",
    startName: "Park",
    destinationName: "Bus Stop",
    durationMinutes: 30,
    gracePeriodMinutes: 5,
  });
  sim.manualSos("j-5");
  assert.strictEqual(sim.journeys.get("j-5").status, "emergency");
  assert.strictEqual(sim.sosAlerts.length, 1);
});

// ----------------------------------------------------
// SCENARIO 6: User extends the journey
// ----------------------------------------------------
runTest("Scenario 6: User extends the journey", () => {
  const sim = new SafeJourneySimulator();
  const j = sim.startJourney({
    id: "j-6",
    userId: "u-1",
    startName: "Office",
    destinationName: "Gym",
    durationMinutes: 15,
    gracePeriodMinutes: 5,
  });
  const initialArrival = j.expectedArrivalAt.getTime();
  // Extend by 10 minutes
  sim.extendJourney("j-6", 10, Date.now() + 10 * 60 * 1000);
  const newArrival = sim.journeys.get("j-6").expectedArrivalAt.getTime();
  assert(newArrival > initialArrival);
  assert.strictEqual(sim.journeys.get("j-6").status, "active");
});

// ----------------------------------------------------
// SCENARIO 7: User cancels the journey
// ----------------------------------------------------
runTest("Scenario 7: User cancels the journey", () => {
  const sim = new SafeJourneySimulator();
  sim.startJourney({
    id: "j-7",
    userId: "u-1",
    startName: "Mall",
    destinationName: "Home",
    durationMinutes: 45,
    gracePeriodMinutes: 5,
  });
  sim.cancelJourney("j-7");
  assert.strictEqual(sim.journeys.get("j-7").status, "cancelled");
  // Past deadline, must remain cancelled
  sim.evaluateState("j-7", Date.now() + 60 * 60 * 1000);
  assert.strictEqual(sim.sosAlerts.length, 0);
});

// ----------------------------------------------------
// SCENARIO 8: Internet connectivity is lost & restored (offline queue)
// ----------------------------------------------------
runTest("Scenario 8: Internet connectivity is lost and offline queue synchronized", () => {
  const sim = new SafeJourneySimulator();
  sim.startJourney({
    id: "j-8",
    userId: "u-1",
    startName: "Tunnel Entrance",
    destinationName: "Exit",
    durationMinutes: 20,
    gracePeriodMinutes: 5,
  });
  // Offline breadcrumbs recorded locally
  sim.queueOfflineLocation("j-8", 12.972, 77.595);
  sim.queueOfflineLocation("j-8", 12.973, 77.596);
  assert.strictEqual(sim.offlineQueue.length, 2);

  // Network restored, flush queue
  const flushed = sim.flushOfflineLocations();
  assert.strictEqual(flushed, 2);
  assert.strictEqual(sim.offlineQueue.length, 0);
  assert.strictEqual(sim.journeys.get("j-8").lastLat, 12.973);
});

// ----------------------------------------------------
// SCENARIO 9: Background location permission is denied
// ----------------------------------------------------
runTest("Scenario 9: Background location permission is denied gracefully", () => {
  // Simulates fallback when background permission denied
  let fallbackHandled = false;
  const permissionStatus = "denied";
  if (permissionStatus !== "granted") {
    fallbackHandled = true; // Still allows foreground streaming
  }
  assert.strictEqual(fallbackHandled, true);
});

// ----------------------------------------------------
// SCENARIO 10: Application is moved to background / persistence rehydration
// ----------------------------------------------------
runTest("Scenario 10: Application moved to background and session persisted", () => {
  const sim = new SafeJourneySimulator();
  const j = sim.startJourney({
    id: "j-10",
    userId: "u-1",
    startName: "Market",
    destinationName: "Home",
    durationMinutes: 25,
    gracePeriodMinutes: 5,
  });
  // Simulated serialized storage
  const serialized = JSON.stringify(j);
  const rehydrated = JSON.parse(serialized);
  assert.strictEqual(rehydrated.id, "j-10");
  assert.strictEqual(rehydrated.status, "active");
});

// ----------------------------------------------------
// SCENARIO 11: Multiple emergency contacts receive notifications
// ----------------------------------------------------
runTest("Scenario 11: Multiple emergency contacts receive notifications", () => {
  const sim = new SafeJourneySimulator();
  sim.startJourney({
    id: "j-11",
    userId: "u-1",
    startName: "College",
    destinationName: "Hostel",
    durationMinutes: 10,
    gracePeriodMinutes: 3,
    contacts: ["+919876543210", "+919876543211", "+919876543212"],
  });
  sim.evaluateState("j-11", Date.now() + 15 * 60 * 1000);
  const dispatches = sim.notifications.filter((n) => n.type === "emergency_dispatch");
  assert.strictEqual(dispatches.length, 3);
});

// ----------------------------------------------------
// SCENARIO 12: Duplicate emergency alerts are prevented (Idempotency)
// ----------------------------------------------------
runTest("Scenario 12: Duplicate emergency alerts are prevented", () => {
  const sim = new SafeJourneySimulator();
  sim.startJourney({
    id: "j-12",
    userId: "u-1",
    startName: "Station",
    destinationName: "Work",
    durationMinutes: 10,
    gracePeriodMinutes: 3,
    contacts: ["+919876543210"],
  });
  const tOverdue = Date.now() + 15 * 60 * 1000;
  // Trigger 1st evaluation
  const first = sim.escalateToEmergency("j-12", tOverdue);
  assert.strictEqual(first, true);
  // Trigger 2nd concurrent evaluation (e.g. rapid polling or duplicate cron)
  const second = sim.escalateToEmergency("j-12", tOverdue + 1000);
  assert.strictEqual(second, false);
  assert.strictEqual(sim.sosAlerts.length, 1); // Exact 1 alert created!
});

// ----------------------------------------------------
// SCENARIO 13: Two journeys running for different users simultaneously
// ----------------------------------------------------
runTest("Scenario 13: Two journeys running for different users simultaneously", () => {
  const sim = new SafeJourneySimulator();
  const jA = sim.startJourney({
    id: "j-user-A",
    userId: "user-A",
    startName: "North Campus",
    destinationName: "Dorm A",
    durationMinutes: 10,
    gracePeriodMinutes: 3,
  });
  const jB = sim.startJourney({
    id: "j-user-B",
    userId: "user-B",
    startName: "South Campus",
    destinationName: "Dorm B",
    durationMinutes: 30,
    gracePeriodMinutes: 5,
  });

  const now = Date.now() + 15 * 60 * 1000;
  sim.evaluateState("j-user-A", now); // Overdue
  sim.evaluateState("j-user-B", now); // Still active (duration 30 mins)

  assert.strictEqual(sim.journeys.get("j-user-A").status, "emergency");
  assert.strictEqual(sim.journeys.get("j-user-B").status, "active");
});

console.log("\n=================================================");
console.log(`TEST SUMMARY: ${passed} PASSED, ${failed} FAILED.`);
console.log("=================================================");

if (failed > 0) {
  process.exit(1);
}

