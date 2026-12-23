// Small shared pieces of the Linked Phones and Voice Guide screens.
import React from "react";
import { StyleSheet, Text, TouchableOpacity } from "react-native";

export function Button({
  label,
  onPress,
  disabled,
  secondary,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      style={[ui.button, secondary && ui.secondary, disabled && ui.disabled]}
      disabled={disabled}
      onPress={onPress}
    >
      <Text style={ui.buttonText}>{label}</Text>
    </TouchableOpacity>
  );
}

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#090d16" },
  content: { padding: 20, paddingBottom: 40, gap: 16 },
  card: { backgroundColor: "#131b2e", borderRadius: 20, borderWidth: 1, borderColor: "#1e293b", padding: 18, gap: 10 },
  title: { color: "#f8fafc", fontSize: 16, fontWeight: "700" },
  text: { color: "#f8fafc", fontSize: 15, lineHeight: 21 },
  muted: { color: "#94a3b8", fontSize: 13, lineHeight: 19 },
  error: { color: "#fca5a5", fontSize: 14, lineHeight: 20 },
  link: { color: "#38bdf8", fontSize: 14, fontWeight: "600" },
  input: { backgroundColor: "#0d1322", borderRadius: 14, borderWidth: 1, borderColor: "#1e293b", color: "#f8fafc", fontSize: 16, padding: 14 },
  button: { backgroundColor: "#0284c7", borderRadius: 14, paddingVertical: 14, paddingHorizontal: 18, alignItems: "center" },
  secondary: { backgroundColor: "#1e293b" },
  disabled: { opacity: 0.5 },
  buttonText: { color: "#ffffff", fontSize: 15, fontWeight: "700" },
});
