import React, { useState } from "react";
import {
  ActivityIndicator,
  Linking,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CRIME_SOURCE, CRIME_SOURCE_URL } from "@/lib/crime-data";
import { useVoiceGuide, type GuideReport } from "@/lib/use-voice-guide";
import { distanceText, isAboveAverage, LIGHTS_UNKNOWN, LONG_WALK_KM, type MapFacts } from "@/lib/voice-guide";
import { AppHeader } from "../components/AppHeader";
import { Button, ui } from "../components/ui";

const EXAMPLES = ["Is this area safe?", "Nearest police station", "Nearest hospital"];
const openLink = (url: string) => {
  void Linking.openURL(url);
  return true;
};

export function VoiceGuideScreen({ navigation }: any) {
  const guide = useVoiceGuide(openLink);
  const [typed, setTyped] = useState("");
  const busy = guide.status !== "idle";
  const askTyped = () => {
    void guide.ask(typed);
    setTyped("");
  };

  return (
    <SafeAreaView style={ui.screen}>
      <AppHeader title="Voice Guide" subtitle="Ask for a route or about an area" />
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Speak"
          disabled={!guide.hasMicrophone || busy}
          onPress={guide.listenAndAsk}
          style={[styles.mic, !guide.hasMicrophone && ui.disabled, guide.status === "listening" && styles.listening]}
        >
          {guide.status === "thinking" ? (
            <ActivityIndicator size="large" color="#ffffff" />
          ) : (
            <Ionicons name="mic" size={44} color="#ffffff" />
          )}
        </TouchableOpacity>
        <Text style={[ui.muted, styles.center]}>
          {guide.status === "listening"
            ? "Listening..."
            : guide.status === "thinking"
              ? "Checking the map and police figures..."
              : guide.hasMicrophone
                ? "Tap and speak"
                : "Expo Go cannot listen. Type, or use the microphone on your keyboard."}
        </Text>

        <TextInput
          style={ui.input}
          value={typed}
          onChangeText={setTyped}
          onSubmitEditing={askTyped}
          placeholder="Or type a question"
          placeholderTextColor="#64748b"
          returnKeyType="send"
          accessibilityLabel="Type a question"
        />
        <Button label="Ask" disabled={busy || !typed.trim()} onPress={askTyped} />

        {!guide.heard && !guide.reply
          ? EXAMPLES.map((text) => <Button key={text} label={text} secondary onPress={() => guide.ask(text)} />)
          : null}
        {guide.heard ? <Text style={ui.muted}>You: “{guide.heard}”</Text> : null}
        {guide.reply ? (
          <View style={ui.card}>
            <Text style={ui.text}>{guide.reply}</Text>
          </View>
        ) : null}
        {guide.report ? <Report report={guide.report} onJourney={() => navigation.navigate("SafeJourneySetup")} /> : null}
        <Button label="Back" secondary onPress={() => navigation.goBack()} />
      </ScrollView>
    </SafeAreaView>
  );
}

function Report({ report, onJourney }: { report: GuideReport; onJourney: () => void }) {
  const { name, crime, facts, routes, newsUrl } = report;
  return (
    <>
      {routes.map((route) => (
        <View key={route.id} style={ui.card}>
          <Text style={ui.title}>{route.name}</Text>
          <Text style={ui.muted}>
            {route.distance}
            {route.distanceKm <= LONG_WALK_KM ? `, ${route.duration} on foot` : ""}
          </Text>
          {route.facts ? <Facts facts={route.facts} /> : null}
          <Button label="Start in Google Maps" onPress={() => openLink(route.url)} />
        </View>
      ))}
      {routes.length > 0 ? <Button label="Turn on Safe Journey for this trip" secondary onPress={onJourney} /> : null}

      {facts ? (
        <View style={ui.card}>
          <Text style={ui.title}>Around {name}</Text>
          <Facts facts={facts} />
        </View>
      ) : null}

      {crime ? (
        <View style={[ui.card, isAboveAverage(crime) && styles.above]}>
          <Text style={ui.title}>Crimes against women, {crime.place}</Text>
          <Text style={styles.rate}>{crime.rate}</Text>
          <Text style={ui.muted}>
            per 1 lakh women in 2023. {crime.level === "city" ? "19 big cities" : "India"} average: {crime.averageRate}.
          </Text>
          <Text style={ui.muted}>
            For the whole {crime.level}. A higher figure can also mean that more women report crimes.
          </Text>
          <Text style={ui.link} accessibilityRole="link" onPress={() => openLink(CRIME_SOURCE_URL)}>
            Source: {CRIME_SOURCE}
          </Text>
        </View>
      ) : null}

      <Button label="Crime news from the last 7 days" secondary onPress={() => openLink(newsUrl)} />
      <Text style={ui.muted}>
        Map facts © OpenStreetMap contributors. The map can miss places. Google Maps may change a route.
      </Text>
    </>
  );
}

function Facts({ facts }: { facts: MapFacts }) {
  return (
    <>
      {([["Police", facts.police], ["Hospitals", facts.hospitals]] as const).map(([label, places]) => (
        <Text key={label} style={ui.muted}>
          <Text style={styles.label}>{label}: </Text>
          {places.length === 0
            ? "None on the map"
            : places.slice(0, 4).map((p) => `${p.name} (${distanceText(p.meters)})`).join(", ")}
          {places.length > 4 ? ` and ${places.length - 4} more` : ""}
        </Text>
      ))}
      <Text style={ui.muted}>
        <Text style={styles.label}>Street lights: </Text>
        {LIGHTS_UNKNOWN}
      </Text>
    </>
  );
}

const styles = StyleSheet.create({
  mic: { alignSelf: "center", width: 112, height: 112, borderRadius: 56, backgroundColor: "#0284c7", alignItems: "center", justifyContent: "center" },
  listening: { backgroundColor: "#dc2626" },
  center: { textAlign: "center" },
  above: { borderColor: "#dc2626" },
  rate: { color: "#f8fafc", fontSize: 30, fontWeight: "800" },
  label: { color: "#f8fafc", fontWeight: "700" },
});
