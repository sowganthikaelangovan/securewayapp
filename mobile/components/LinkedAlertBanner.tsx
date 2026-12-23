import React from "react";
import { SafeAreaView, StyleSheet, Text, TouchableOpacity } from "react-native";
import { useCircle } from "@/lib/circle-store";

export function LinkedAlertBanner({ onPress }: { onPress: () => void }) {
  const others = useCircle().circle?.alerts.filter((a) => !a.mine) ?? [];
  if (others.length === 0) return null;
  return (
    <SafeAreaView style={styles.banner}>
      <TouchableOpacity onPress={onPress} accessibilityRole="alert" style={styles.button}>
        <Text style={styles.text}>
          {others.map((a) => a.name).join(", ")} {others.length === 1 ? "needs" : "need"} help. Tap to see where.
        </Text>
      </TouchableOpacity>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  banner: { backgroundColor: "#dc2626" },
  button: { paddingHorizontal: 20, paddingVertical: 14 },
  text: { color: "#ffffff", fontSize: 15, fontWeight: "700", textAlign: "center" },
});
