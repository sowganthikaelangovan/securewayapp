// Speaking and listening in a browser. Phones use speech.native.ts, which Metro picks first.

export async function canListen(): Promise<boolean> {
  return !!recognitionClass();
}

export function speak(text: string) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-IN";
  window.speechSynthesis.speak(utterance);
}

export function stopSpeaking() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}

export function listen(): Promise<string> {
  const Recognition = recognitionClass();
  if (!Recognition) return Promise.reject(new Error("This browser cannot listen. Type your question."));
  return new Promise((resolve, reject) => {
    const recognition = new Recognition();
    recognition.lang = "en-IN";
    recognition.onresult = (event: any) => resolve(event.results[0][0].transcript);
    recognition.onerror = (event: any) => reject(new Error(explainSpeechError(event.error)));
    // Always the last event, so this only counts when nothing came before it.
    recognition.onend = () => reject(new Error(explainSpeechError("no-speech")));
    recognition.start();
  });
}

const recognitionClass = () =>
  (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

export function explainSpeechError(code: string): string {
  if (code === "not-allowed" || code === "service-not-allowed") {
    return "The microphone is not allowed. Allow it in settings, or type your question.";
  }
  if (code === "no-speech") return "I did not hear anything. Try again, or type your question.";
  return "Listening does not work right now. Type your question.";
}
