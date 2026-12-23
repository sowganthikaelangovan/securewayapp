import React, { useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  StyleSheet,
  Alert,
  Modal,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  useSafeJourney,
  confirmSafeArrival,
  extendSafeJourney,
  triggerJourneyEmergency,
  cancelSafeJourney,
} from "@/lib/safe-journey-store";
import { useSecureway } from "@/lib/secureway-store";
import { AppHeader } from "../components/AppHeader";
import { MapboxMapView } from "../components/MapboxMapView";
import { ArrivalConfirmationModal } from "../components/ArrivalConfirmationModal";

const ALERT_STATUS_LABEL = {
  pending: "Queued",
  sending: "Sending",
  sent: "Alert sent",
  failed: "Not delivered",
  cancelled: "Cancelled",
};

export function SafeJourneyActiveScreen({ navigation }: any) {
  const { contacts } = useSecureway();
  const {
    activeJourney,
    remainingSeconds,
    graceRemainingSeconds,
    progressRatio,
    isAwaitingConfirmation,
    isGracePeriod,
    isEmergency,
    isServerWatched,
    alerts,
  } = useSafeJourney();

  const [extendModalVisible, setExtendModalVisible] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  // If no journey is active, prompt to go back to Setup
  if (!activeJourney) {
    return (
      <SafeAreaView style={styles.container}>
        <AppHeader title="Safe Journey" subtitle="No Active Journey" />
        <View style={styles.emptyContainer}>
          <View style={styles.emptyIconBg}>
            <Ionicons name="checkmark-done-circle" size={48} color="#22c55e" />
          </View>
          <Text style={styles.emptyTitle}>No Journey in Progress</Text>
          <Text style={styles.emptySub}>
            You have no active Dead Man's Switch session. Configure a new trip to begin real-time protection.
          </Text>
          <TouchableOpacity
            style={styles.newJourneyBtn}
            onPress={() => navigation.navigate("SafeJourneySetup")}
          >
            <Ionicons name="add-circle" size={20} color="#ffffff" />
            <Text style={styles.newJourneyBtnText}>Start New Safe Journey</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // Formatting digital timer: HH:MM:SS or MM:SS
  const formatTimer = (totalSecs: number) => {
    const hours = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;
    if (hours > 0) {
      return `${hours.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
    }
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  const handleArrivalSuccess = async () => {
    setActionLoading(true);
    try {
      await confirmSafeArrival(activeJourney.id);
      Alert.alert("Arrival Confirmed! 🎉", "You've arrived safely. The automatic alert is switched off.");
      navigation.navigate("Home");
    } catch (err: any) {
      Alert.alert("Error", err.message || "Failed to confirm arrival.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleExtend = async (extraMins: number) => {
    setExtendModalVisible(false);
    setActionLoading(true);
    try {
      await extendSafeJourney(activeJourney.id, extraMins);
      Alert.alert("Journey Extended", `Added ${extraMins} minutes to your expected arrival time.`);
    } catch (err: any) {
      Alert.alert("Error", err.message || "Failed to extend journey.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleEmergencySOS = () => {
    Alert.alert(
      "Confirm Emergency SOS",
      "This will message your emergency contacts with your last GPS location. It does not call the police: dial 112 for that.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "YES, I NEED HELP",
          style: "destructive",
          onPress: async () => {
            setActionLoading(true);
            try {
              await triggerJourneyEmergency(activeJourney.id);
            } catch (err: any) {
              Alert.alert("Alert not sent", err.message);
            } finally {
              setActionLoading(false);
            }
          },
        },
      ]
    );
  };

  const handleCancelJourney = () => {
    Alert.alert(
      "Cancel Safe Journey?",
      "Stopping the journey will disarm the Dead Man's Switch and stop background location tracking.",
      [
        { text: "Keep Active", style: "cancel" },
        {
          text: "End Journey",
          style: "destructive",
          onPress: async () => {
            try {
              await cancelSafeJourney(activeJourney.id);
              navigation.navigate("Home");
            } catch (err: any) {
              Alert.alert("Journey not cancelled", err.message);
            }
          },
        },
      ]
    );
  };

  // Status Badge Colors & Labels
  let statusColor = "#22c55e"; // Green
  let statusText = "JOURNEY ACTIVE";
  let statusIcon = "shield-checkmark";

  if (isEmergency) {
    statusColor = "#ef4444"; // Red
    statusText = "EMERGENCY ESCALATION TRIGGERED";
    statusIcon = "warning";
  } else if (isGracePeriod) {
    statusColor = "#f97316"; // Orange
    statusText = "GRACE PERIOD ACTIVE";
    statusIcon = "hourglass";
  } else if (isAwaitingConfirmation) {
    statusColor = "#eab308"; // Yellow
    statusText = "AWAITING ARRIVAL CONFIRMATION";
    statusIcon = "alarm";
  }

  const expectedArrivalDate = new Date(activeJourney.expectedArrivalAt);
  const expectedArrivalStr = expectedArrivalDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  const activeContacts = contacts.filter(
    (c) =>
      activeJourney.emergencyContactIds.length === 0 ||
      activeJourney.emergencyContactIds.includes(c.id)
  );

  return (
    <SafeAreaView style={styles.container}>
      <AppHeader
        title="Safe Journey"
        subtitle={activeJourney.destinationName.split(",")[0]}
        isAlert={isEmergency}
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* 1. Status Indicator Header Bar */}
        <View style={[styles.statusBar, { borderColor: statusColor, backgroundColor: `${statusColor}15` }]}>
          <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
          <Ionicons name={statusIcon as any} size={16} color={statusColor} />
          <Text style={[styles.statusLabel, { color: statusColor }]}>{statusText}</Text>
        </View>

        {!isServerWatched && (
          <View style={styles.alertCard} accessibilityRole="alert">
            <Text style={styles.alertCardTitle}>Your contacts will not be alerted automatically</Text>
            <Text style={styles.alertCardText}>
              SecureWay could not reach its server, so this is only a timer on your phone. Tell someone about your trip.
            </Text>
          </View>
        )}

        {isEmergency && alerts.length > 0 && (
          <View style={styles.alertCard}>
            <Text style={styles.alertCardTitle}>Emergency messages</Text>
            {alerts.map((a, i) => (
              <Text key={i} style={styles.alertCardText}>
                {a.contactName}: {ALERT_STATUS_LABEL[a.status]}
              </Text>
            ))}
          </View>
        )}

        {/* 2. Interactive Map with Corridor & Markers */}
        <View style={styles.mapContainer}>
          <MapboxMapView
            userLat={activeJourney.lastKnownLat}
            userLng={activeJourney.lastKnownLng}
            zoom={14}
            routeCoordinates={activeJourney.routeGeometry}
            markers={[
              {
                id: "current",
                lat: activeJourney.lastKnownLat,
                lng: activeJourney.lastKnownLng,
                title: "You",
                type: "user",
              },
              {
                id: "destination",
                lat: activeJourney.destinationLat,
                lng: activeJourney.destinationLng,
                title: activeJourney.destinationName,
                type: "destination",
              },
            ]}
            style={{ height: 210, borderRadius: 20 }}
          />

          {/* Live Sharing Overlay Badge */}
          {activeJourney.shareLiveLocation && (
            <View style={styles.liveSharingBadge}>
              <View style={styles.pulsingGreenDot} />
              <Text style={styles.liveSharingText}>Live Location Streaming</Text>
            </View>
          )}
        </View>

        {/* 3. Hero Countdown Timer Card (Matches Reference Image 2) */}
        <View style={styles.timerCard}>
          <Text style={styles.timerSubheader}>
            {isGracePeriod
              ? "GRACE PERIOD REMAINING"
              : isAwaitingConfirmation
              ? "ARRIVAL CHECK-IN DUE"
              : "TIME REMAINING"}
          </Text>

          {/* Large Digital Clock */}
          <Text style={[styles.digitalClock, isGracePeriod && { color: "#f97316" }, isEmergency && { color: "#ef4444" }]}>
            {isGracePeriod ? formatTimer(graceRemainingSeconds) : formatTimer(remainingSeconds)}
          </Text>

          {/* Circular / Linear Progress Meter */}
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressBar,
                {
                  width: `${Math.round(progressRatio * 100)}%`,
                  backgroundColor: isGracePeriod ? "#f97316" : "#22c55e",
                },
              ]}
            />
          </View>

          {/* Center Check-In Prompt Button */}
          <TouchableOpacity
            style={styles.centerSafeBtn}
            activeOpacity={0.8}
            onPress={handleArrivalSuccess}
          >
            <View style={styles.safeIconCircle}>
              <Ionicons name="shield-checkmark" size={28} color="#22c55e" />
            </View>
            <Text style={styles.centerSafeBtnText}>I'm Safe</Text>
          </TouchableOpacity>

          <Text style={styles.timerNotice}>
            If you don't check in before the countdown ends, we'll notify your emergency contacts to ensure your safety.
          </Text>
        </View>

        {/* 4. Journey Details Strip */}
        <View style={styles.detailsCard}>
          <View style={styles.detailRow}>
            <View style={styles.detailIconBg}>
              <Ionicons name="flag" size={16} color="#0284c7" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.detailLabel}>DESTINATION</Text>
              <Text style={styles.detailValue} numberOfLines={2}>
                {activeJourney.destinationName}
              </Text>
            </View>
          </View>

          <View style={styles.detailDivider} />

          <View style={styles.twoColRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.detailLabel}>EXPECTED ARRIVAL</Text>
              <Text style={styles.detailValue}>{expectedArrivalStr}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.detailLabel}>GRACE PERIOD</Text>
              <Text style={styles.detailValue}>{activeJourney.gracePeriodMinutes} mins</Text>
            </View>
          </View>

          <View style={styles.detailDivider} />

          {/* Guardians Participating */}
          <View>
            <Text style={styles.detailLabel}>
              MONITORING GUARDIANS ({activeContacts.length})
            </Text>
            <View style={styles.contactsWrap}>
              {activeContacts.map((c) => (
                <View key={c.id} style={styles.contactChip}>
                  <Ionicons name="person" size={12} color="#0284c7" />
                  <Text style={styles.contactChipText}>{c.name}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* 5. Action Buttons (I've Arrived Safely, Extend Journey, SOS) */}
        <View style={styles.actionsContainer}>
          <TouchableOpacity
            style={styles.arriveBtn}
            activeOpacity={0.85}
            disabled={actionLoading}
            onPress={handleArrivalSuccess}
          >
            {actionLoading ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <>
                <Ionicons name="checkmark-done" size={22} color="#ffffff" />
                <Text style={styles.arriveBtnText}>I've Arrived Safely</Text>
              </>
            )}
          </TouchableOpacity>

          <View style={styles.secondaryRow}>
            <TouchableOpacity
              style={styles.extendBtn}
              activeOpacity={0.85}
              onPress={() => setExtendModalVisible(true)}
            >
              <Ionicons name="add-circle-outline" size={18} color="#f59e0b" />
              <Text style={styles.extendBtnText}>Extend Journey</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.sosBtn}
              activeOpacity={0.85}
              onPress={handleEmergencySOS}
            >
              <Ionicons name="warning" size={18} color="#ffffff" />
              <Text style={styles.sosBtnText}>Emergency SOS</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.cancelLink} onPress={handleCancelJourney}>
            <Text style={styles.cancelLinkText}>Cancel Safe Journey</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Arrival Confirmation Modal (Matches Reference Image 1) */}
      <ArrivalConfirmationModal
        visible={isAwaitingConfirmation || isGracePeriod}
        destinationName={activeJourney.destinationName}
        graceRemainingSeconds={graceRemainingSeconds}
        loading={actionLoading}
        onConfirmSafe={handleArrivalSuccess}
        onNeedHelp={handleEmergencySOS}
        onStayAlert={() => handleExtend(10)}
      />

      {/* Extend Duration Picker Modal */}
      <Modal visible={extendModalVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.extendModalContent}>
            <Text style={styles.extendModalTitle}>Extend Journey Time</Text>
            <Text style={styles.extendModalSub}>
              Running late or delayed by traffic? Add extra minutes to push back the Dead Man's Switch deadline.
            </Text>

            <View style={styles.extendOptionsGrid}>
              {[5, 10, 15, 30].map((mins) => (
                <TouchableOpacity
                  key={mins}
                  style={styles.extendOptionBtn}
                  onPress={() => handleExtend(mins)}
                >
                  <Text style={styles.extendOptionText}>+{mins} Mins</Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity
              style={styles.extendDismissBtn}
              onPress={() => setExtendModalVisible(false)}
            >
              <Text style={styles.extendDismissText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  alertCard: {
    backgroundColor: "#7f1d1d", borderRadius: 16, borderWidth: 1,
    borderColor: "#ef4444", padding: 14, marginBottom: 14, gap: 4,
  },
  alertCardTitle: { color: "#ffffff", fontSize: 14, fontWeight: "700" },
  alertCardText: { color: "#fee2e2", fontSize: 13 },
  container: {
    flex: 1,
    backgroundColor: "#090d16",
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
    gap: 14,
  },
  statusBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusLabel: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  mapContainer: {
    borderRadius: 20,
    overflow: "hidden",
    position: "relative",
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  liveSharingBadge: {
    position: "absolute",
    top: 12,
    left: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(15, 23, 42, 0.85)",
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  pulsingGreenDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#22c55e",
  },
  liveSharingText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#ffffff",
  },
  timerCard: {
    backgroundColor: "#0d1322",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#1e293b",
    padding: 20,
    alignItems: "center",
  },
  timerSubheader: {
    fontSize: 11,
    fontWeight: "800",
    color: "#64748b",
    letterSpacing: 1,
  },
  digitalClock: {
    fontSize: 48,
    fontWeight: "900",
    color: "#ffffff",
    fontVariant: ["tabular-nums"],
    marginVertical: 12,
    letterSpacing: 2,
  },
  progressTrack: {
    width: "100%",
    height: 6,
    backgroundColor: "#1e293b",
    borderRadius: 3,
    overflow: "hidden",
    marginBottom: 20,
  },
  progressBar: {
    height: "100%",
    borderRadius: 3,
  },
  centerSafeBtn: {
    alignItems: "center",
    gap: 6,
    paddingVertical: 10,
  },
  safeIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "rgba(34, 197, 94, 0.15)",
    borderWidth: 2,
    borderColor: "#22c55e",
    alignItems: "center",
    justifyContent: "center",
  },
  centerSafeBtnText: {
    fontSize: 16,
    fontWeight: "800",
    color: "#22c55e",
  },
  timerNotice: {
    fontSize: 12,
    color: "#64748b",
    textAlign: "center",
    lineHeight: 16,
    marginTop: 14,
    paddingHorizontal: 16,
  },
  detailsCard: {
    backgroundColor: "#0d1322",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#1e293b",
    padding: 16,
    gap: 12,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  detailIconBg: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(2, 132, 199, 0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  detailLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: "#64748b",
    letterSpacing: 0.5,
  },
  detailValue: {
    fontSize: 14,
    fontWeight: "700",
    color: "#f8fafc",
    marginTop: 2,
  },
  detailDivider: {
    height: 1,
    backgroundColor: "#1e293b",
  },
  twoColRow: {
    flexDirection: "row",
  },
  contactsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 6,
  },
  contactChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#131b2e",
    borderWidth: 1,
    borderColor: "#26354f",
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  contactChipText: {
    fontSize: 12,
    color: "#94a3b8",
    fontWeight: "600",
  },
  actionsContainer: {
    gap: 12,
    marginTop: 6,
  },
  arriveBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#22c55e",
    borderRadius: 20,
    paddingVertical: 18,
    shadowColor: "#22c55e",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 8,
  },
  arriveBtnText: {
    color: "#ffffff",
    fontSize: 17,
    fontWeight: "800",
  },
  secondaryRow: {
    flexDirection: "row",
    gap: 10,
  },
  extendBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#131b2e",
    borderWidth: 1,
    borderColor: "#f59e0b",
    borderRadius: 16,
    paddingVertical: 14,
  },
  extendBtnText: {
    color: "#f59e0b",
    fontSize: 14,
    fontWeight: "700",
  },
  sosBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#ef4444",
    borderRadius: 16,
    paddingVertical: 14,
  },
  sosBtnText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "800",
  },
  cancelLink: {
    alignItems: "center",
    paddingVertical: 8,
  },
  cancelLinkText: {
    fontSize: 13,
    color: "#64748b",
    fontWeight: "600",
  },
  emptyContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
    gap: 16,
  },
  emptyIconBg: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: "rgba(34, 197, 94, 0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#f8fafc",
  },
  emptySub: {
    fontSize: 14,
    color: "#64748b",
    textAlign: "center",
    lineHeight: 20,
  },
  newJourneyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#0284c7",
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 16,
    marginTop: 8,
  },
  newJourneyBtnText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "700",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.75)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  extendModalContent: {
    width: "100%",
    backgroundColor: "#0d1322",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#1e293b",
    padding: 24,
    alignItems: "center",
  },
  extendModalTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#f8fafc",
  },
  extendModalSub: {
    fontSize: 13,
    color: "#64748b",
    textAlign: "center",
    marginTop: 6,
    marginBottom: 20,
    lineHeight: 18,
  },
  extendOptionsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    width: "100%",
    marginBottom: 16,
  },
  extendOptionBtn: {
    flexBasis: "47%",
    paddingVertical: 14,
    backgroundColor: "#131b2e",
    borderWidth: 1,
    borderColor: "#26354f",
    borderRadius: 14,
    alignItems: "center",
  },
  extendOptionText: {
    fontSize: 15,
    fontWeight: "800",
    color: "#38bdf8",
  },
  extendDismissBtn: {
    paddingVertical: 8,
  },
  extendDismissText: {
    fontSize: 14,
    color: "#94a3b8",
    fontWeight: "600",
  },
});
