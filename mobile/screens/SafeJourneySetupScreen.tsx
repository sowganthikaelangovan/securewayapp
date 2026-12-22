import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Switch,
  SafeAreaView,
  StyleSheet,
  Alert,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSecureway } from "@/lib/secureway-store";
import { getCurrentLiveLocation, reverseGeocodeCoords } from "@/lib/location-service";
import { searchLocationCoordinates, calculateSafeRoutes, ComputedRoute } from "@/lib/maps-service";
import { startSafeJourney } from "@/lib/safe-journey-store";
import { AppHeader } from "../components/AppHeader";
import { MapboxMapView } from "../components/MapboxMapView";

// Dev builds add 1 minute, so a missed check-in can be shown live in a demo.
const GRACE_PERIOD_OPTIONS = __DEV__ ? [1, 3, 5, 10] : [3, 5, 10, 15];
const DURATION_PRESETS = __DEV__ ? [1, 15, 30, 60] : [15, 30, 45, 60];

export function SafeJourneySetupScreen({ navigation }: any) {
  const { user, contacts } = useSecureway();

  const [originAddress, setOriginAddress] = useState<string>("Detecting GPS location...");
  const [originCoords, setOriginCoords] = useState<{ lat: number; lng: number } | null>(null);

  const [destinationInput, setDestinationInput] = useState("");
  const [selectedDestination, setSelectedDestination] = useState<{
    name: string;
    lat: number;
    lng: number;
  } | null>(null);

  const [computedRoute, setComputedRoute] = useState<ComputedRoute | null>(null);
  const [durationMinutes, setDurationMinutes] = useState<number>(30);
  const [gracePeriodMinutes, setGracePeriodMinutes] = useState<number>(5);
  const [shareLiveLocation, setShareLiveLocation] = useState<boolean>(true);
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);

  const [loadingLocation, setLoadingLocation] = useState(false);
  const [searchingRoute, setSearchingRoute] = useState(false);
  const [startingJourney, setStartingJourney] = useState(false);

  useEffect(() => {
    initOrigin();
    if (contacts.length > 0) {
      setSelectedContactIds(contacts.map((c) => c.id));
    }
  }, [contacts]);

  const initOrigin = async () => {
    setLoadingLocation(true);
    try {
      const loc = await getCurrentLiveLocation();
      if (loc) {
        setOriginCoords(loc);
        const addr = await reverseGeocodeCoords(loc.lat, loc.lng);
        setOriginAddress(addr);
      } else {
        setOriginAddress("Unable to acquire GPS coordinates");
      }
    } catch {
      setOriginAddress("GPS acquisition error");
    } finally {
      setLoadingLocation(false);
    }
  };

  const handleSearchDestination = async () => {
    if (!destinationInput.trim()) {
      Alert.alert("Enter Destination", "Please enter a destination landmark, address, or station.");
      return;
    }

    setSearchingRoute(true);
    try {
      const origin = originCoords || { lat: user?.lat || 12.9716, lng: user?.lng || 77.5946 };
      const resolved = await searchLocationCoordinates(destinationInput);

      if (!resolved) {
        throw new Error("Could not find coordinates for this destination. Please try another address.");
      }

      setSelectedDestination({
        name: resolved.formattedAddress,
        lat: resolved.lat,
        lng: resolved.lng,
      });

      // Calculate path with safety metrics
      const calculated = await calculateSafeRoutes(origin, { lat: resolved.lat, lng: resolved.lng });
      if (calculated.length > 0) {
        const topRoute = calculated[0];
        setComputedRoute(topRoute);
        // Automatically default duration with safety buffer
        const recommendedMins = Math.max(10, Math.ceil(topRoute.durationMins * 1.2));
        setDurationMinutes(recommendedMins);
      }
    } catch (err: any) {
      Alert.alert("Destination Search Failed", err.message || "Failed to calculate route.");
    } finally {
      setSearchingRoute(false);
    }
  };

  const toggleContact = (id: string) => {
    if (selectedContactIds.includes(id)) {
      setSelectedContactIds(selectedContactIds.filter((cid) => cid !== id));
    } else {
      setSelectedContactIds([...selectedContactIds, id]);
    }
  };

  const handleStartJourney = async () => {
    if (!selectedDestination || !originCoords) {
      Alert.alert("Missing Destination", "Please search and select a destination before starting.");
      return;
    }

    if (durationMinutes <= 0) {
      Alert.alert("Invalid Duration", "Please choose an expected journey duration.");
      return;
    }

    if (contacts.length > 0 && selectedContactIds.length === 0) {
      Alert.alert(
        "No Contacts Selected",
        "You haven't selected any emergency contacts for the Dead Man's Switch. Are you sure?",
        [
          { text: "Select Contacts", style: "cancel" },
          { text: "Proceed Anyway", style: "destructive", onPress: () => executeStart() },
        ]
      );
      return;
    }

    await executeStart();
  };

  const executeStart = async () => {
    setStartingJourney(true);
    try {
      const active = await startSafeJourney({
        user: {
          id: user?.id || "guest-user",
          name: user?.name || "SecureWay user",
          phone: user?.phone || "",
        },
        startName: originAddress,
        startLat: originCoords!.lat,
        startLng: originCoords!.lng,
        destinationName: selectedDestination!.name,
        destinationLat: selectedDestination!.lat,
        destinationLng: selectedDestination!.lng,
        routeGeometry: computedRoute?.routeCoordinates,
        estimatedDurationMinutes: durationMinutes,
        gracePeriodMinutes,
        emergencyContacts: contacts.filter((c) => selectedContactIds.includes(c.id)),
        shareLiveLocation,
      });

      navigation.navigate("SafeJourneyActive", { journeyId: active.id });
    } catch (err: any) {
      Alert.alert("Journey Initialization Error", err.message || "Failed to start safe journey.");
    } finally {
      setStartingJourney(false);
    }
  };

  // Calculate live expected arrival time
  const expectedDate = new Date(Date.now() + durationMinutes * 60 * 1000);
  const expectedTimeStr = expectedDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  return (
    <SafeAreaView style={styles.container}>
      <AppHeader title="Safe Journey" subtitle="Dead Man's Switch Configuration" />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Concept Explainer Banner */}
        <View style={styles.explainerBanner}>
          <View style={styles.explainerIconBg}>
            <Ionicons name="timer-outline" size={20} color="#0284c7" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.explainerTitle}>Dead Man's Switch Active</Text>
            <Text style={styles.explainerSub}>
              If you do not confirm safe arrival within the grace period after reaching your destination, SecureWay will automatically trigger SOS and alert your guardians.
            </Text>
          </View>
        </View>

        {/* 1. Origin Card */}
        <View style={styles.sectionCard}>
          <View style={styles.cardHeaderRow}>
            <View style={[styles.badgeIcon, { backgroundColor: "#0284c7" }]}>
              <Ionicons name="navigate-circle" size={16} color="#ffffff" />
            </View>
            <Text style={styles.cardHeaderTitle}>STARTING LOCATION</Text>
            <TouchableOpacity onPress={initOrigin} disabled={loadingLocation} style={styles.refreshIconBtn}>
              {loadingLocation ? (
                <ActivityIndicator size="small" color="#0284c7" />
              ) : (
                <Ionicons name="refresh" size={16} color="#0284c7" />
              )}
            </TouchableOpacity>
          </View>
          <Text style={styles.addressText} numberOfLines={2}>
            {originAddress}
          </Text>
        </View>

        {/* 2. Destination Input & Search */}
        <View style={styles.sectionCard}>
          <View style={styles.cardHeaderRow}>
            <View style={[styles.badgeIcon, { backgroundColor: "#ef4444" }]}>
              <Ionicons name="location" size={16} color="#ffffff" />
            </View>
            <Text style={styles.cardHeaderTitle}>DESTINATION</Text>
          </View>

          <View style={styles.searchRow}>
            <TextInput
              style={styles.input}
              placeholder="Search destination, station, landmark..."
              placeholderTextColor="#64748b"
              value={destinationInput}
              onChangeText={setDestinationInput}
              onSubmitEditing={handleSearchDestination}
              returnKeyType="search"
            />
            <TouchableOpacity
              style={styles.searchBtn}
              onPress={handleSearchDestination}
              disabled={searchingRoute}
            >
              {searchingRoute ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Ionicons name="search" size={18} color="#ffffff" />
              )}
            </TouchableOpacity>
          </View>

          {selectedDestination && (
            <View style={styles.destinationResultBox}>
              <Ionicons name="checkmark-circle" size={16} color="#22c55e" />
              <Text style={styles.destinationResultText} numberOfLines={2}>
                {selectedDestination.name}
              </Text>
            </View>
          )}
        </View>

        {/* 3. Interactive Route Map Preview */}
        {selectedDestination && originCoords && (
          <View style={styles.mapSection}>
            <MapboxMapView
              userLat={originCoords.lat}
              userLng={originCoords.lng}
              zoom={13}
              routeCoordinates={computedRoute?.routeCoordinates}
              markers={[
                { id: "start", lat: originCoords.lat, lng: originCoords.lng, title: "Start", type: "user" },
                { id: "dest", lat: selectedDestination.lat, lng: selectedDestination.lng, title: "Destination", type: "destination" },
              ]}
              style={{ height: 200, borderRadius: 20 }}
            />
            {computedRoute && (
              <View style={styles.routeStatsRow}>
                <View style={styles.routeStatItem}>
                  <Text style={styles.statLabel}>DISTANCE</Text>
                  <Text style={styles.statValue}>{computedRoute.distance}</Text>
                </View>
                <View style={styles.routeStatItem}>
                  <Text style={styles.statLabel}>EST. TIME</Text>
                  <Text style={styles.statValue}>{computedRoute.duration}</Text>
                </View>
                <View style={styles.routeStatItem}>
                  <Text style={styles.statLabel}>SAFETY SCORE</Text>
                  <Text style={[styles.statValue, { color: "#22c55e" }]}>{computedRoute.safetyScore}/100</Text>
                </View>
              </View>
            )}
          </View>
        )}

        {/* 4. Journey Duration & Arrival Target */}
        <View style={styles.sectionCard}>
          <View style={styles.cardHeaderRow}>
            <View style={[styles.badgeIcon, { backgroundColor: "#f59e0b" }]}>
              <Ionicons name="time" size={16} color="#ffffff" />
            </View>
            <Text style={styles.cardHeaderTitle}>JOURNEY DURATION</Text>
            <Text style={styles.expectedPill}>Arrives ~{expectedTimeStr}</Text>
          </View>

          <View style={styles.presetRow}>
            {DURATION_PRESETS.map((mins) => (
              <TouchableOpacity
                key={mins}
                style={[styles.presetChip, durationMinutes === mins && styles.presetChipActive]}
                onPress={() => setDurationMinutes(mins)}
              >
                <Text style={[styles.presetText, durationMinutes === mins && styles.presetTextActive]}>
                  {mins} mins
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* 5. Dead Man's Switch Grace Period (3, 5, 10, 15 mins) */}
        <View style={styles.sectionCard}>
          <View style={styles.cardHeaderRow}>
            <View style={[styles.badgeIcon, { backgroundColor: "#ec4899" }]}>
              <Ionicons name="hourglass" size={16} color="#ffffff" />
            </View>
            <Text style={styles.cardHeaderTitle}>GRACE PERIOD FOR CHECK-IN</Text>
          </View>
          <Text style={styles.fieldSub}>
            Time allowed to confirm safety once arrival deadline passes before automatic SOS fires:
          </Text>

          <View style={styles.presetRow}>
            {GRACE_PERIOD_OPTIONS.map((mins) => (
              <TouchableOpacity
                key={mins}
                style={[styles.presetChip, gracePeriodMinutes === mins && styles.presetChipActiveGrace]}
                onPress={() => setGracePeriodMinutes(mins)}
              >
                <Text style={[styles.presetText, gracePeriodMinutes === mins && styles.presetTextActive]}>
                  {mins} mins
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* 6. Emergency Contacts to Notify */}
        <View style={styles.sectionCard}>
          <View style={styles.cardHeaderRow}>
            <View style={[styles.badgeIcon, { backgroundColor: "#8b5cf6" }]}>
              <Ionicons name="people" size={16} color="#ffffff" />
            </View>
            <Text style={styles.cardHeaderTitle}>EMERGENCY CONTACTS ({selectedContactIds.length})</Text>
          </View>

          {contacts.length === 0 ? (
            <Text style={styles.noContactsText}>
              No emergency contacts added yet. Add trusted contacts in the Contacts tab to enable automatic distress dispatch.
            </Text>
          ) : (
            contacts.map((contact) => {
              const isSelected = selectedContactIds.includes(contact.id);
              return (
                <TouchableOpacity
                  key={contact.id}
                  style={[styles.contactRow, isSelected && styles.contactRowSelected]}
                  activeOpacity={0.8}
                  onPress={() => toggleContact(contact.id)}
                >
                  <Ionicons
                    name={isSelected ? "checkbox" : "square-outline"}
                    size={20}
                    color={isSelected ? "#0284c7" : "#64748b"}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.contactName}>{contact.name}</Text>
                    <Text style={styles.contactPhone}>{contact.phone} • {contact.relation}</Text>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </View>

        {/* 7. Automatic Location Sharing Toggle */}
        <View style={[styles.sectionCard, styles.toggleCard]}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={styles.toggleTitle}>Automatic Live Location Sharing</Text>
            <Text style={styles.toggleSub}>
              Share continuous GPS breadcrumbs with selected emergency guardians during the journey.
            </Text>
          </View>
          <Switch
            value={shareLiveLocation}
            onValueChange={setShareLiveLocation}
            trackColor={{ false: "#1e293b", true: "#0284c7" }}
            thumbColor="#ffffff"
          />
        </View>

        {/* Start Safe Journey Action Button */}
        <TouchableOpacity
          style={[styles.startBtn, startingJourney && { opacity: 0.7 }]}
          activeOpacity={0.85}
          disabled={startingJourney}
          onPress={handleStartJourney}
        >
          {startingJourney ? (
            <ActivityIndicator size="small" color="#ffffff" />
          ) : (
            <>
              <Ionicons name="shield-checkmark" size={22} color="#ffffff" />
              <Text style={styles.startBtnText}>Start Safe Journey</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#090d16",
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
    gap: 14,
  },
  explainerBanner: {
    flexDirection: "row",
    backgroundColor: "rgba(2, 132, 199, 0.12)",
    borderColor: "#0284c7",
    borderWidth: 1,
    borderRadius: 20,
    padding: 14,
    gap: 12,
    alignItems: "center",
  },
  explainerIconBg: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(2, 132, 199, 0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  explainerTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#38bdf8",
  },
  explainerSub: {
    fontSize: 12,
    color: "#94a3b8",
    lineHeight: 16,
    marginTop: 2,
  },
  sectionCard: {
    backgroundColor: "#0d1322",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#1e293b",
    padding: 16,
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  badgeIcon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  cardHeaderTitle: {
    fontSize: 11,
    fontWeight: "800",
    color: "#94a3b8",
    letterSpacing: 0.8,
    flex: 1,
  },
  refreshIconBtn: {
    padding: 4,
  },
  addressText: {
    fontSize: 14,
    color: "#f8fafc",
    fontWeight: "500",
    lineHeight: 20,
  },
  searchRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
  },
  input: {
    flex: 1,
    backgroundColor: "#131b2e",
    borderWidth: 1,
    borderColor: "#26354f",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: "#ffffff",
    fontSize: 14,
  },
  searchBtn: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: "#0284c7",
    alignItems: "center",
    justifyContent: "center",
  },
  destinationResultBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(34, 197, 94, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(34, 197, 94, 0.3)",
    borderRadius: 12,
    padding: 10,
    marginTop: 10,
  },
  destinationResultText: {
    flex: 1,
    fontSize: 13,
    color: "#4ade80",
    fontWeight: "500",
  },
  mapSection: {
    backgroundColor: "#0d1322",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#1e293b",
    overflow: "hidden",
  },
  routeStatsRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingVertical: 12,
    backgroundColor: "#131b2e",
    borderTopWidth: 1,
    borderTopColor: "#1e293b",
  },
  routeStatItem: {
    alignItems: "center",
  },
  statLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: "#64748b",
  },
  statValue: {
    fontSize: 14,
    fontWeight: "800",
    color: "#f8fafc",
    marginTop: 2,
  },
  fieldSub: {
    fontSize: 12,
    color: "#64748b",
    marginBottom: 12,
  },
  expectedPill: {
    fontSize: 12,
    fontWeight: "700",
    color: "#38bdf8",
  },
  presetRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 6,
  },
  presetChip: {
    flex: 1,
    paddingVertical: 10,
    backgroundColor: "#131b2e",
    borderWidth: 1,
    borderColor: "#26354f",
    borderRadius: 12,
    alignItems: "center",
  },
  presetChipActive: {
    backgroundColor: "#0284c7",
    borderColor: "#0284c7",
  },
  presetChipActiveGrace: {
    backgroundColor: "#ec4899",
    borderColor: "#ec4899",
  },
  presetText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#94a3b8",
  },
  presetTextActive: {
    color: "#ffffff",
  },
  contactRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#1e293b",
  },
  contactRowSelected: {
    backgroundColor: "rgba(2, 132, 199, 0.05)",
  },
  contactName: {
    fontSize: 14,
    fontWeight: "600",
    color: "#f8fafc",
  },
  contactPhone: {
    fontSize: 12,
    color: "#64748b",
  },
  noContactsText: {
    fontSize: 13,
    color: "#64748b",
    lineHeight: 18,
    marginTop: 4,
  },
  toggleCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  toggleTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#f8fafc",
  },
  toggleSub: {
    fontSize: 12,
    color: "#64748b",
    marginTop: 2,
  },
  startBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#0284c7",
    borderRadius: 20,
    paddingVertical: 18,
    shadowColor: "#0284c7",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 8,
    marginTop: 8,
  },
  startBtnText: {
    color: "#ffffff",
    fontSize: 17,
    fontWeight: "800",
  },
});
