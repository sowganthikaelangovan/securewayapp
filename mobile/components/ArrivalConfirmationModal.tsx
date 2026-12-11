import React from "react";
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

interface ArrivalConfirmationModalProps {
  visible: boolean;
  destinationName: string;
  graceRemainingSeconds: number;
  loading?: boolean;
  onConfirmSafe: () => void;
  onNeedHelp: () => void;
  onStayAlert: () => void;
}

export function ArrivalConfirmationModal({
  visible,
  destinationName,
  graceRemainingSeconds,
  loading = false,
  onConfirmSafe,
  onNeedHelp,
  onStayAlert,
}: ArrivalConfirmationModalProps) {
  const mins = Math.floor(graceRemainingSeconds / 60);
  const secs = graceRemainingSeconds % 60;
  const timeFormatted = `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;

  return (
    <Modal visible={visible} transparent animationType="slide">
      <View style={styles.overlay}>
        {/* iOS-Style Push Notification Pill banner at the top */}
        <View style={styles.notificationBanner}>
          <View style={styles.notificationIconBg}>
            <Ionicons name="shield-checkmark" size={18} color="#ffffff" />
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.notificationHeaderRow}>
              <Text style={styles.notificationTitle}>Check-in update: Required</Text>
              <Text style={styles.notificationTime}>now</Text>
            </View>
            <Text style={styles.notificationBody}>
              Expected arrival at {destinationName || "your destination"}. Confirm your safety before the timer expires.
            </Text>
          </View>
        </View>

        {/* Center/Bottom Confirmation Card (matches reference UI design) */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Is everything OK?</Text>
          <Text style={styles.cardSubtitle}>
            SecureWay is checking in to verify you reached your destination safely. If you don't respond, we will alert your emergency contacts.
          </Text>

          {/* Grace Period Countdown Pill */}
          <View style={styles.timerPill}>
            <Ionicons name="timer" size={18} color="#f59e0b" />
            <Text style={styles.timerPillLabel}>DEAD MAN'S SWITCH:</Text>
            <Text style={styles.timerPillValue}>{timeFormatted}</Text>
          </View>

          {loading ? (
            <ActivityIndicator size="large" color="#0284c7" style={{ marginVertical: 20 }} />
          ) : (
            <View style={styles.buttonStack}>
              {/* Green Action: Yes, I'm OK */}
              <TouchableOpacity
                style={styles.btnSafe}
                activeOpacity={0.85}
                onPress={onConfirmSafe}
              >
                <Ionicons name="checkmark-circle" size={22} color="#ffffff" />
                <Text style={styles.btnSafeText}>Yes, I'm OK</Text>
              </TouchableOpacity>

              {/* Red Action: No, alert friends */}
              <TouchableOpacity
                style={styles.btnAlert}
                activeOpacity={0.85}
                onPress={onNeedHelp}
              >
                <Ionicons name="warning" size={20} color="#ffffff" />
                <Text style={styles.btnAlertText}>No, alert friends</Text>
              </TouchableOpacity>

              {/* White/Bordered Action: Unsure, stay alert */}
              <TouchableOpacity
                style={styles.btnUnsure}
                activeOpacity={0.85}
                onPress={onStayAlert}
              >
                <Ionicons name="eye" size={20} color="#0f172a" />
                <Text style={styles.btnUnsureText}>Unsure, stay alert (+10 mins)</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(9, 13, 22, 0.75)",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 54,
    paddingBottom: 34,
  },
  notificationBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#ffffff",
    borderRadius: 22,
    paddingVertical: 12,
    paddingHorizontal: 14,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 8,
  },
  notificationIconBg: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#f97316",
    alignItems: "center",
    justifyContent: "center",
  },
  notificationHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  notificationTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0f172a",
  },
  notificationTime: {
    fontSize: 11,
    color: "#94a3b8",
  },
  notificationBody: {
    fontSize: 12,
    color: "#475569",
    marginTop: 2,
    lineHeight: 16,
  },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 32,
    padding: 24,
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 18,
    elevation: 12,
  },
  cardTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: "#0f172a",
    textAlign: "center",
  },
  cardSubtitle: {
    fontSize: 13,
    color: "#64748b",
    textAlign: "center",
    lineHeight: 19,
    marginTop: 8,
    paddingHorizontal: 8,
  },
  timerPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#fef3c7",
    borderColor: "#fde68a",
    borderWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 20,
    marginTop: 16,
    marginBottom: 20,
  },
  timerPillLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: "#b45309",
    letterSpacing: 0.5,
  },
  timerPillValue: {
    fontSize: 14,
    fontWeight: "900",
    color: "#b45309",
    fontVariant: ["tabular-nums"],
  },
  buttonStack: {
    width: "100%",
    gap: 12,
  },
  btnSafe: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#22c55e",
    borderRadius: 18,
    paddingVertical: 16,
  },
  btnSafeText: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "700",
  },
  btnAlert: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#ef4444",
    borderRadius: 18,
    paddingVertical: 16,
  },
  btnAlertText: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "700",
  },
  btnUnsure: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 18,
    paddingVertical: 15,
  },
  btnUnsureText: {
    color: "#0f172a",
    fontSize: 15,
    fontWeight: "700",
  },
});
