import React, { useState } from "react";
import { Alert, Linking, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { WebView } from "react-native-webview";
import { useSecureway } from "@/lib/secureway-store";
import {
  createCircleCode,
  describeAlertLocation,
  endCircleAlert,
  formatCode,
  joinCircle,
  leaveCircle,
  useCircle,
  type CircleAlert,
} from "@/lib/circle-store";
import { mapEmbedUrl } from "@/lib/maps-service";
import { AppHeader } from "../components/AppHeader";
import { Button, ui } from "../components/ui";

const MapView = WebView as any;

export function CircleScreen({ navigation }: any) {
  const { user } = useSecureway();
  const { circle, offline } = useCircle();
  const [name, setName] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const myName = (name ?? user?.name ?? "").trim();
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const confirmLeave = () =>
    Alert.alert("Unlink this phone?", "The others will no longer get your alerts.", [
      { text: "Keep linked", style: "cancel" },
      { text: "Unlink", style: "destructive", onPress: () => run(leaveCircle) },
    ]);

  return (
    <SafeAreaView style={ui.screen}>
      <AppHeader title="Linked Phones" subtitle="Alert each other and share location" />
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        {circle?.alerts.map((a) => (
          <AlertCard key={a.id} alert={a} offline={offline} onStop={() => run(endCircleAlert)} />
        ))}
        {error ? <Text accessibilityRole="alert" style={ui.error}>{error}</Text> : null}
        {offline ? <Text style={ui.muted}>No connection to the server. Trying again.</Text> : null}

        {circle ? (
          <>
            <View style={ui.card}>
              <Text style={ui.title}>Phones in your group</Text>
              {circle.members.map((m) => (
                <Text key={m.id} style={ui.text}>
                  {m.name}
                  {m.me ? " (this phone)" : ""}
                </Text>
              ))}
              <Text style={ui.muted}>They see your location only while your alert is on.</Text>
            </View>
            <View style={ui.card}>
              {circle.code ? (
                <>
                  <Text style={ui.muted}>Type this code on the other phone. It works for 15 minutes.</Text>
                  <Text selectable style={styles.code}>{formatCode(circle.code)}</Text>
                </>
              ) : null}
              <Button
                label={circle.code ? "Make a new code" : "Add a phone"}
                secondary={!!circle.code}
                disabled={busy}
                onPress={() => run(() => createCircleCode(myName))}
              />
            </View>
            <Button label="Unlink this phone" secondary disabled={busy} onPress={confirmLeave} />
          </>
        ) : (
          <>
            <Text style={ui.muted}>
              Link up to 5 phones. When one presses SOS, the others get an alert and see where that person is.
            </Text>
            <View style={ui.card}>
              <Text style={ui.title}>Your name, as the others will see it</Text>
              <TextInput style={ui.input} value={name ?? user?.name ?? ""} maxLength={40} onChangeText={setName} accessibilityLabel="Your name" />
            </View>
            <View style={ui.card}>
              <Text style={ui.title}>First phone</Text>
              <Button label="Make a code" disabled={busy || !myName} onPress={() => run(() => createCircleCode(myName))} />
            </View>
            <View style={ui.card}>
              <Text style={ui.title}>Other phones</Text>
              <TextInput
                style={ui.input}
                value={code}
                onChangeText={setCode}
                placeholder="AB12-CD34"
                placeholderTextColor="#64748b"
                autoCapitalize="characters"
                autoCorrect={false}
                accessibilityLabel="Code"
              />
              <Button label="Link this phone" disabled={busy || !myName || !code.trim()} onPress={() => run(() => joinCircle(code, myName))} />
            </View>
          </>
        )}
        <Button label="Back" secondary onPress={() => navigation.goBack()} />
      </ScrollView>
    </SafeAreaView>
  );
}

function AlertCard({ alert, offline, onStop }: { alert: CircleAlert; offline: boolean; onStop: () => void }) {
  const { lat, lng } = alert;
  return (
    <View style={[ui.card, styles.alert]}>
      <Text style={ui.title}>{alert.mine ? "Your alert is on" : `${alert.name} needs help`}</Text>
      {lat !== null && lng !== null ? (
        <View style={styles.map}>
          <MapView source={{ uri: mapEmbedUrl({ lat, lng }) }} />
        </View>
      ) : null}
      <Text style={ui.muted}>
        {describeAlertLocation(alert)}
        {offline ? " No connection, so this may be old." : ""}
      </Text>
      {alert.mine ? (
        <Button label="I'm safe, stop the alert" secondary onPress={onStop} />
      ) : (
        <>
          {lat !== null ? (
            <Button
              label="Go there"
              onPress={() => void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`)}
            />
          ) : null}
          <Button label="Call 112" secondary onPress={() => void Linking.openURL("tel:112")} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  code: { color: "#f8fafc", fontSize: 32, fontWeight: "800", letterSpacing: 3, textAlign: "center" },
  alert: { borderColor: "#dc2626", borderWidth: 2 },
  map: { height: 240, borderRadius: 14, overflow: "hidden" },
});
