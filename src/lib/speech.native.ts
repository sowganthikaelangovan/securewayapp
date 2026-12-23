// Speaking and listening on a phone. Expo Go can speak, but has no speech recognition: that
// needs a development build. Importing the package without it crashes, so check first.
import { requireOptionalNativeModule } from "expo";
import * as Speech from "expo-speech";
import { explainSpeechError } from "./speech.ts";

type Recognition = typeof import("expo-speech-recognition").ExpoSpeechRecognitionModule;

const recognition: Recognition | null = requireOptionalNativeModule("ExpoSpeechRecognition")
  ? require("expo-speech-recognition").ExpoSpeechRecognitionModule
  : null;

export async function canListen(): Promise<boolean> {
  return !!recognition?.isRecognitionAvailable();
}

export function speak(text: string) {
  void Speech.stop();
  Speech.speak(text, { language: "en-IN" });
}

export function stopSpeaking() {
  void Speech.stop();
}

export async function listen(): Promise<string> {
  if (!recognition) throw new Error("Expo Go cannot listen. Type, or use the microphone on your keyboard.");
  const { granted } = await recognition.requestPermissionsAsync();
  if (!granted) throw new Error(explainSpeechError("not-allowed"));

  return new Promise((resolve, reject) => {
    const subscriptions = [
      recognition.addListener("result", (event) => {
        if (event.isFinal) resolve(event.results[0]?.transcript ?? "");
      }),
      recognition.addListener("error", (event) => reject(new Error(explainSpeechError(event.error)))),
      recognition.addListener("end", () => {
        subscriptions.forEach((s) => s.remove());
        reject(new Error(explainSpeechError("no-speech"))); // no effect after a result
      }),
    ];
    recognition.start({ lang: "en-IN", interimResults: false });
  });
}
