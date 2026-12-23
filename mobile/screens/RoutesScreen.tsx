import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  SafeAreaView,
  StyleSheet,
  Alert,
  Linking,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSecureway } from "@/lib/secureway-store";
import { getCurrentLiveLocation, reverseGeocodeCoords } from "@/lib/location-service";
import { calculateSafeRoutes, directionsUrl, type ComputedRoute } from "@/lib/maps-service";
import { AppHeader } from "../components/AppHeader";
import { RouteCard } from "../components/RouteCard";
import { MapboxMapView } from "../components/MapboxMapView";

export function RoutesScreen({ navigation }: any) {
  const { user } = useSecureway();
  const [destination, setDestination] = useState("");
  const [originAddress, setOriginAddress] = useState<string>("Current Location");
  const [routes, setRoutes] = useState<ComputedRoute[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);

  const userLat = user?.lat ?? 0;
  const userLng = user?.lng ?? 0;

  useEffect(() => {
    initUserOrigin();
  }, []);

  const initUserOrigin = async () => {
    const loc = await getCurrentLiveLocation();
    if (loc) {
      const addr = await reverseGeocodeCoords(loc.lat, loc.lng);
      setOriginAddress(addr);
    }
  };

  const handleSearchRoutes = async () => {
    if (!destination.trim()) {
      Alert.alert("Enter Destination", "Please type a destination, street, or landmark.");
      return;
    }

    setLoading(true);
    try {
      let origin = { lat: userLat, lng: userLng };
      if (origin.lat === 0 && origin.lng === 0) {
        const freshLoc = await getCurrentLiveLocation();
        if (freshLoc) {
          origin = freshLoc;
        } else {
          throw new Error("Unable to fetch current GPS position. Please enable location permissions.");
        }
      }

      const calculated = await calculateSafeRoutes(origin, destination);
      setRoutes(calculated);
    } catch (err: any) {
      Alert.alert("Route Calculation Error", err.message || "Failed to find routes to destination.");
    } finally {
      setLoading(false);
    }
  };

  const handleSelectRoute = (route: ComputedRoute) => {
    setSelectedRouteId(route.id);
    const path = route.routeCoordinates.map(([lng, lat]) => ({ lat, lng }));
    // Through the middle of the path, or Google Maps would pick its own route.
    const url = directionsUrl(path[0], path[path.length - 1], true, path[Math.floor(path.length / 2)]);
    Linking.openURL(url).catch(() => Alert.alert("Could not open Google Maps"));
  };

  const activeRoute = routes.find((r) => r.id === selectedRouteId) || routes[0];

  return (
    <SafeAreaView style={styles.container}>
      <AppHeader title="Routes" subtitle="Walking routes from where you are" />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Origin Pill */}
        <View style={styles.originCard}>
          <Ionicons name="navigate-circle" size={20} color="#0284c7" />
          <View style={{ flex: 1 }}>
            <Text style={styles.originLabel}>STARTING POINT</Text>
            <Text style={styles.originValue} numberOfLines={1}>
              {originAddress}
            </Text>
          </View>
        </View>

        {/* Search Bar */}
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color="#64748b" />
          <TextInput
            style={styles.searchInput}
            placeholder="Enter destination address or landmark..."
            placeholderTextColor="#64748b"
            value={destination}
            onChangeText={setDestination}
            onSubmitEditing={handleSearchRoutes}
            returnKeyType="search"
          />
          <TouchableOpacity style={styles.findBtn} onPress={handleSearchRoutes}>
            <Text style={styles.findBtnText}>Search</Text>
          </TouchableOpacity>
        </View>

        {/* Live Mapbox Map  */}
        <View style={{ marginBottom: 16 }}>
          <MapboxMapView
            userLat={userLat !== 0 ? userLat : 12.9716}
            userLng={userLng !== 0 ? userLng : 77.5946}
            zoom={routes.length > 0 ? 14 : 15}
            routeCoordinates={activeRoute?.routeCoordinates}
            style={{ height: 230, borderRadius: 20 }}
          />
        </View>

        {/* Loading Indicator */}
        {loading && (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color="#0284c7" />
            <Text style={styles.loadingText}>Looking for walking routes...</Text>
          </View>
        )}

        {/* Empty Search State */}
        {!loading && routes.length === 0 && (
          <View style={styles.emptyState}>
            <Ionicons name="map-outline" size={48} color="#334155" />
            <Text style={styles.emptyTitle}>Search Any Destination</Text>
            <Text style={styles.emptySub}>
              Type a destination above to see walking routes.
            </Text>
          </View>
        )}

        {/* Route Items */}
        {!loading &&
          routes.map((route) => (
            <RouteCard
              key={route.id}
              route={route}
              onSelect={handleSelectRoute}
            />
          ))}

        {!loading && routes.length > 0 && (
          <TouchableOpacity
            style={styles.startJourneyCta}
            activeOpacity={0.85}
            onPress={() => navigation.navigate("SafeJourneySetup")}
          >
            <Ionicons name="timer" size={20} color="#ffffff" />
            <Text style={styles.startJourneyCtaText}>
              Start Safe Journey with Dead Man's Switch
            </Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#090d16",
  },
  content: {
    paddingBottom: 32,
  },
  originCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(2, 132, 199, 0.1)",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 14,
    marginHorizontal: 20,
    marginTop: 12,
    borderWidth: 1,
    borderColor: "rgba(2, 132, 199, 0.2)",
    gap: 10,
  },
  originLabel: {
    color: "#0284c7",
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1,
  },
  originValue: {
    color: "#f8fafc",
    fontSize: 13,
    fontWeight: "600",
    marginTop: 2,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#131b2e",
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginHorizontal: 20,
    marginVertical: 12,
    borderWidth: 1,
    borderColor: "#1e293b",
    gap: 10,
  },
  searchInput: {
    flex: 1,
    color: "#f8fafc",
    fontSize: 14,
  },
  findBtn: {
    backgroundColor: "#0284c7",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  findBtnText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "600",
  },
  loadingContainer: {
    alignItems: "center",
    justifyContent: "center",
    padding: 40,
    gap: 12,
  },
  loadingText: {
    color: "#94a3b8",
    fontSize: 14,
  },
  emptyState: {
    alignItems: "center",
    padding: 40,
    gap: 8,
  },
  emptyTitle: {
    color: "#f8fafc",
    fontSize: 18,
    fontWeight: "700",
    marginTop: 8,
  },
  emptySub: {
    color: "#94a3b8",
    fontSize: 13,
    textAlign: "center",
    lineHeight: 18,
  },
  startJourneyCta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#0284c7",
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: 18,
    marginTop: 14,
    shadowColor: "#0284c7",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  startJourneyCtaText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "700",
  },
});
