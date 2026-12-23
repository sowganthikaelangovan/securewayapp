import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { ComputedRoute } from "@/lib/maps-service";

interface RouteCardProps {
  route: ComputedRoute;
  onSelect: (route: ComputedRoute) => void;
}

export function RouteCard({ route, onSelect }: RouteCardProps) {
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.name}>{route.name}</Text>
      </View>

      <Text style={styles.metricsText}>
        {route.distance} • {route.duration}
      </Text>

      <TouchableOpacity style={styles.navBtn} activeOpacity={0.8} onPress={() => onSelect(route)}>
        <Ionicons name="navigate" size={16} color="#ffffff" />
        <Text style={styles.navBtnText}>Start in Google Maps</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#131b2e",
    borderRadius: 20,
    padding: 18,
    marginVertical: 8,
    marginHorizontal: 20,
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  name: {
    color: "#f8fafc",
    fontSize: 17,
    fontWeight: "700",
    flex: 1,
    marginRight: 8,
  },
  metricsText: {
    color: "#94a3b8",
    fontSize: 13,
    marginTop: 4,
  },
  navBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#0284c7",
    paddingVertical: 12,
    borderRadius: 14,
    marginTop: 16,
    gap: 8,
  },
  navBtnText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "600",
  },
});
