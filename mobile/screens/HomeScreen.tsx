import React, { useState } from "react";
import {
  View,
  Text,
  ScrollView,
  Modal,
  TouchableOpacity,
  Linking,
  StyleSheet,
  SafeAreaView,
  Alert,
  Platform,
  TextInput,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSecureway, recordSos, clearAlert, Contact } from "@/lib/secureway-store";
import { useSafeJourney } from "@/lib/safe-journey-store";
import {
  describeMyAlert,
  endCircleAlert,
  isMyAlertOn,
  raiseCircleAlert,
  useCircle,
} from "@/lib/circle-store";
import { AppHeader } from "../components/AppHeader";
import { StatusBanner } from "../components/StatusBanner";
import { SosButton } from "../components/SosButton";
import { QuickActionTile } from "../components/QuickActionTile";
import { getCurrentLiveLocation, reverseGeocodeCoords } from "@/lib/location-service";

export function HomeScreen({ navigation }: any) {
  const { user, contacts } = useSecureway();
  const circle = useCircle();
  const status = user?.status === "alert" || isMyAlertOn(circle) ? "alert" : "safe";
  const { activeJourney, isGracePeriod, isAwaitingConfirmation } = useSafeJourney();
  const [sosModalVisible, setSosModalVisible] = useState(false);
  const [sosAddress, setSosAddress] = useState<string>("");
  const [specificPhone, setSpecificPhone] = useState<string>("");
  const [sendingSms, setSendingSms] = useState(false);

  const getEmergencyMessage = (lat: number, lng: number, addressStr: string) => {
    const googleMapsUrl = `https://maps.google.com/?q=${lat},${lng}`;
    const locationText = addressStr ? `${addressStr} (${googleMapsUrl})` : googleMapsUrl;
    return `🚨 EMERGENCY SOS ALERT! I need immediate help.\nMy live GPS location: ${locationText}\nSent via SecureWay App.`;
  };

  const sendWhatsAppEmergency = (targetPhone?: string) => {
    const phone = targetPhone || specificPhone || (contacts.length > 0 ? contacts[0].phone : "");
    const cleanNumber = phone.replace(/[^\d]/g, "");

    if (!cleanNumber) {
      Alert.alert(
        "Enter Phone Number",
        "Please type a phone number in the box above or select an emergency contact."
      );
      return;
    }

    const message = getEmergencyMessage(user?.lat ?? 0, user?.lng ?? 0, sosAddress);
    const waUrl = `https://wa.me/${cleanNumber}?text=${encodeURIComponent(message)}`;

    Linking.openURL(waUrl).catch((err) => {
      console.warn("WhatsApp open error:", err);
      Alert.alert("Error Opening WhatsApp", "Make sure WhatsApp is installed on this device.");
    });
  };

  const sendSmsEmergency = async (targetPhone?: string) => {
    let phoneNumbers: string[] = [];
    if (targetPhone || specificPhone) {
      const clean = (targetPhone || specificPhone).replace(/[^\d+]/g, "");
      if (clean) phoneNumbers = [clean];
    } else if (contacts.length > 0) {
      phoneNumbers = contacts.map((c) => c.phone.replace(/[^\d+]/g, "")).filter(Boolean);
    }

    if (phoneNumbers.length === 0) {
      Alert.alert(
        "Enter Phone Number",
        "Please enter a recipient phone number or add an emergency contact."
      );
      return;
    }

    const message = getEmergencyMessage(user?.lat ?? 0, user?.lng ?? 0, sosAddress);
    setSendingSms(true);
    try {
      if (Platform.OS !== "web") {
        const ExpoSms = await import("expo-sms");
        const isAvailable = await ExpoSms.isAvailableAsync();
        if (isAvailable) {
          await ExpoSms.sendSMSAsync(phoneNumbers, message);
          return;
        }
      }
      const recipients = phoneNumbers.join(",");
      const separator = Platform.OS === "ios" ? "&" : "?";
      const smsUrl = `sms:${recipients}${separator}body=${encodeURIComponent(message)}`;
      await Linking.openURL(smsUrl);
    } catch (err) {
      console.warn("SMS trigger note:", err);
    } finally {
      setSendingSms(false);
    }
  };

  const handleSosPress = async () => {
    setSosModalVisible(true);
    void raiseCircleAlert();
    try {
      let lat = user?.lat ?? 0;
      let lng = user?.lng ?? 0;
      let addressStr = "";

      const currentLoc = await getCurrentLiveLocation();
      if (currentLoc) {
        lat = currentLoc.lat;
        lng = currentLoc.lng;
        addressStr = await reverseGeocodeCoords(lat, lng);
        setSosAddress(addressStr);
      }

      await recordSos(lat, lng);
      // Auto-dispatch to contacts if present
      if (contacts.length > 0) {
        void sendSmsEmergency();
      }
    } catch (err) {
      console.error("SOS trigger error", err);
    }
  };

  const handleClearAlert = async () => {
    try {
      await endCircleAlert();
      await clearAlert();
    } catch (err) {
      Alert.alert("Your linked phones still see the alert", (err as Error).message);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <AppHeader
        title={`Hi, ${user?.name?.split(" ")[0] ?? "SecureWay"}`}
        subtitle="Your safety shield is active"
        isAlert={status === "alert"}
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <StatusBanner status={status} alertDetail={describeMyAlert(circle)} onClearAlert={handleClearAlert} />

        {activeJourney && (
          <TouchableOpacity
            style={styles.activeJourneyCard}
            activeOpacity={0.85}
            onPress={() =>
              navigation.navigate("SafeJourneyActive", { journeyId: activeJourney.id })
            }
          >
            <View style={styles.activeJourneyHeader}>
              <View
                style={[
                  styles.activeJourneyIconBg,
                  isGracePeriod && { backgroundColor: "rgba(249, 115, 22, 0.2)" },
                ]}
              >
                <Ionicons
                  name={isGracePeriod ? "hourglass" : isAwaitingConfirmation ? "alarm" : "shield-checkmark"}
                  size={20}
                  color={isGracePeriod ? "#f97316" : isAwaitingConfirmation ? "#eab308" : "#22c55e"}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.activeJourneyTitle,
                    isGracePeriod && { color: "#f97316" },
                    isAwaitingConfirmation && { color: "#eab308" },
                  ]}
                >
                  {isGracePeriod
                    ? "⚠️ Grace Period Check-in Required"
                    : isAwaitingConfirmation
                    ? "⏰ Have You Reached Safely?"
                    : "🛡️ Safe Journey Active"}
                </Text>
                <Text style={styles.activeJourneySub} numberOfLines={1}>
                  Destination: {activeJourney.destinationName}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
            </View>
          </TouchableOpacity>
        )}

        <SosButton onPress={handleSosPress} isAlert={status === "alert"} />

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>QUICK ACTIONS</Text>
        </View>

        <QuickActionTile
          title="Safe Journey"
          subtitle={
            activeJourney
              ? "Active session in progress • Tap to open"
              : "Dead Man's Switch with auto-escalation"
          }
          icon={<Ionicons name="timer" size={22} color="#06b6d4" />}
          iconBgColor="rgba(6, 182, 212, 0.15)"
          onPress={() =>
            activeJourney
              ? navigation.navigate("SafeJourneyActive", { journeyId: activeJourney.id })
              : navigation.navigate("SafeJourneySetup")
          }
        />

        <QuickActionTile
          title="Voice Guide"
          subtitle="Ask for a route, or what is known about an area"
          icon={<Ionicons name="mic" size={22} color="#22c55e" />}
          iconBgColor="rgba(34, 197, 94, 0.15)"
          onPress={() => navigation.navigate("VoiceGuide")}
        />

        <QuickActionTile
          title="Linked Phones"
          subtitle={
            circle.circle
              ? `${circle.circle.members.length} of 5 phones linked`
              : "Alert 2 or 3 phones at once with a code"
          }
          icon={<Ionicons name="phone-portrait" size={22} color="#ef4444" />}
          iconBgColor="rgba(239, 68, 68, 0.15)"
          onPress={() => navigation.navigate("Circle")}
        />

        <QuickActionTile
          title="Share Live Location"
          subtitle="Allow trusted circle to track your path"
          icon={<Ionicons name="location" size={22} color="#0284c7" />}
          iconBgColor="rgba(2, 132, 199, 0.15)"
          onPress={() => navigation.navigate("Location")}
        />

        <QuickActionTile
          title="Emergency Contacts"
          subtitle={`${contacts.length} trusted ${contacts.length === 1 ? "person" : "people"} configured`}
          icon={<Ionicons name="people" size={22} color="#8b5cf6" />}
          iconBgColor="rgba(139, 92, 246, 0.15)"
          onPress={() => navigation.navigate("Contacts")}
        />

        <QuickActionTile
          title="Find a Route"
          subtitle="Walking routes from where you are"
          icon={<Ionicons name="navigate" size={22} color="#f59e0b" />}
          iconBgColor="rgba(245, 158, 11, 0.15)"
          onPress={() => navigation.navigate("Routes")}
        />
      </ScrollView>

      {/* SOS Active Emergency Modal */}
      <Modal visible={sosModalVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View style={styles.modalIconBg}>
                <Ionicons name="warning" size={28} color="#ef4444" />
              </View>
              <TouchableOpacity onPress={() => setSosModalVisible(false)} style={styles.closeBtn}>
                <Ionicons name="close" size={20} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalTitle}>SOS is on</Text>
            <Text style={styles.modalSub}>
              {describeMyAlert(circle)}
              {contacts.length > 0 && " Your contacts get the SMS only after you press send."}
            </Text>

            {sosAddress ? (
              <View style={styles.locationBadge}>
                <Ionicons name="pin" size={14} color="#38bdf8" />
                <Text style={styles.locationBadgeText} numberOfLines={2}>
                  {sosAddress}
                </Text>
              </View>
            ) : null}

            {/* Direct Dispatch to Specific Person / Guardian */}
            <View style={styles.specificBox}>
              <Text style={styles.specificLabel}>SEND DIRECT TO SPECIFIC PERSON / GUARDIAN</Text>
              <View style={styles.phoneInputRow}>
                <Ionicons name="phone-portrait" size={16} color="#0284c7" />
                <TextInput
                  style={styles.specificInput}
                  placeholder="Enter phone e.g. +91 9876543210"
                  placeholderTextColor="#64748b"
                  keyboardType="phone-pad"
                  value={specificPhone}
                  onChangeText={setSpecificPhone}
                />
              </View>
              <View style={styles.actionRow}>
                <TouchableOpacity
                  style={styles.waBtn}
                  activeOpacity={0.8}
                  onPress={() => sendWhatsAppEmergency()}
                >
                  <Ionicons name="logo-whatsapp" size={17} color="#ffffff" />
                  <Text style={styles.btnActionText}>WhatsApp</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.smsBtn}
                  activeOpacity={0.8}
                  disabled={sendingSms}
                  onPress={() => sendSmsEmergency()}
                >
                  <Ionicons name="chatbubble-ellipses" size={17} color="#ffffff" />
                  <Text style={styles.btnActionText}>{sendingSms ? "Sending..." : "SMS Alert"}</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Broadcast to all contacts */}
            {contacts.length > 0 && (
              <TouchableOpacity
                style={styles.broadcastSmsBtn}
                activeOpacity={0.8}
                disabled={sendingSms}
                onPress={() => sendSmsEmergency()}
              >
                <Ionicons name="paper-plane" size={16} color="#ffffff" />
                <Text style={styles.broadcastSmsText}>
                  {sendingSms ? "Preparing SMS..." : `Send SMS to All ${contacts.length} Contacts`}
                </Text>
              </TouchableOpacity>
            )}

            {/* Contacts List with Instant One-Tap Buttons */}
            <Text style={[styles.specificLabel, { marginTop: 12, marginBottom: 6 }]}>
              EMERGENCY CONTACTS ({contacts.length})
            </Text>
            <ScrollView style={styles.contactsList} showsVerticalScrollIndicator={false}>
              {contacts.length === 0 ? (
                <Text style={{ color: "#94a3b8", textAlign: "center", marginVertical: 12 }}>
                  No emergency contacts added yet. Type a number above to dispatch alert!
                </Text>
              ) : (
                contacts.map((c: Contact) => (
                  <View key={c.id} style={styles.modalContactItem}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.contactName}>{c.name}</Text>
                      <Text style={styles.contactPhone}>{c.phone}</Text>
                    </View>
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <TouchableOpacity
                        style={[styles.miniBtn, { backgroundColor: "#25D366" }]}
                        onPress={() => sendWhatsAppEmergency(c.phone)}
                      >
                        <Ionicons name="logo-whatsapp" size={16} color="#ffffff" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.miniBtn, { backgroundColor: "#0284c7" }]}
                        onPress={() => sendSmsEmergency(c.phone)}
                      >
                        <Ionicons name="chatbubble-ellipses" size={15} color="#ffffff" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.miniBtn, { backgroundColor: "#ef4444" }]}
                        onPress={() => Linking.openURL(`tel:${c.phone.replace(/[^\d+]/g, "")}`)}
                      >
                        <Ionicons name="call" size={15} color="#ffffff" />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
            </ScrollView>

            <TouchableOpacity style={styles.dismissBtn} onPress={() => setSosModalVisible(false)}>
              <Text style={styles.dismissBtnText}>Close Modal</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#090d16",
  },
  scrollContent: {
    paddingBottom: 32,
  },
  activeJourneyCard: {
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 8,
    backgroundColor: "#0d1322",
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: "#0284c7",
    padding: 14,
  },
  activeJourneyHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  activeJourneyIconBg: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(34, 197, 94, 0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  activeJourneyTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#38bdf8",
  },
  activeJourneySub: {
    fontSize: 12,
    color: "#94a3b8",
    marginTop: 2,
  },
  sectionHeader: {
    paddingHorizontal: 20,
    marginTop: 16,
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: "700",
    color: "#64748b",
    letterSpacing: 1.5,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.75)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalContent: {
    width: "100%",
    backgroundColor: "#131b2e",
    borderRadius: 24,
    padding: 24,
    borderWidth: 1,
    borderColor: "#1e293b",
    maxHeight: "85%",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  modalIconBg: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "rgba(239, 68, 68, 0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  closeBtn: {
    padding: 6,
    borderRadius: 20,
    backgroundColor: "#1e293b",
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: "700",
    color: "#f8fafc",
    marginTop: 16,
  },
  modalSub: {
    fontSize: 13,
    color: "#94a3b8",
    marginTop: 4,
    lineHeight: 18,
  },
  locationBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(56, 189, 248, 0.12)",
    padding: 10,
    borderRadius: 12,
    marginVertical: 12,
    gap: 8,
  },
  locationBadgeText: {
    color: "#38bdf8",
    fontSize: 12,
    flex: 1,
  },
  broadcastSmsBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ef4444",
    paddingVertical: 12,
    borderRadius: 14,
    gap: 8,
    marginVertical: 8,
  },
  broadcastSmsText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "700",
  },
  contactsList: {
    marginVertical: 10,
    maxHeight: 180,
  },
  modalContactItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#1e293b",
    padding: 14,
    borderRadius: 14,
    marginVertical: 4,
  },
  contactName: {
    color: "#f8fafc",
    fontSize: 14,
    fontWeight: "600",
  },
  contactPhone: {
    color: "#94a3b8",
    fontSize: 12,
    marginTop: 2,
  },
  dialBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#10b981",
    alignItems: "center",
    justifyContent: "center",
  },
  miniBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  specificBox: {
    backgroundColor: "#1e293b",
    borderRadius: 16,
    padding: 12,
    marginVertical: 8,
    borderWidth: 1,
    borderColor: "#334155",
  },
  specificLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: "#94a3b8",
    letterSpacing: 0.8,
    marginBottom: 6,
  },
  phoneInputRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#0d1322",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
    borderWidth: 1,
    borderColor: "#1e293b",
    marginBottom: 10,
  },
  specificInput: {
    flex: 1,
    color: "#f8fafc",
    fontSize: 14,
  },
  actionRow: {
    flexDirection: "row",
    gap: 8,
  },
  waBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#25D366",
    paddingVertical: 10,
    borderRadius: 12,
    gap: 6,
  },
  smsBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#0284c7",
    paddingVertical: 10,
    borderRadius: 12,
    gap: 6,
  },
  btnActionText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "700",
  },
  dismissBtn: {
    backgroundColor: "#334155",
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: "center",
    marginTop: 8,
  },
  dismissBtnText: {
    color: "#f8fafc",
    fontSize: 15,
    fontWeight: "600",
  },
});
