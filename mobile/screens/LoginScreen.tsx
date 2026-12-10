import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  SafeAreaView,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { verifyOtp } from "@/lib/secureway-store";

// ─── Native Firebase Auth ─────────────────────────────────────────────────────
// Uses @react-native-firebase/auth — sends REAL SMS OTP via Firebase without reCAPTCHA
let nativeAuth: any = null;
let nativeGoogleSignin: any = null;
let PhoneAuthProvider: any = null;

try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  nativeAuth = require("@react-native-firebase/auth").default;
} catch (e) {
  console.warn("@react-native-firebase/auth not available:", e);
}

try {
  const googleSignin = require("@react-native-google-signin/google-signin");
  nativeGoogleSignin = googleSignin.GoogleSignin;
  // Configure Google Sign-In with your Web Client ID from Firebase Console
  // Authentication → Sign-in method → Google → Web SDK config → Web client ID
  nativeGoogleSignin.configure({
    webClientId: "182883918097-r0q0p9sfaavq4f2t3dvhtc2e8cd5t655.apps.googleusercontent.com",
    offlineAccess: true,
  });
} catch (e) {
  console.warn("@react-native-google-signin not available:", e);
}

// Demo login skips real verification. Allowed only in dev (Expo Go / metro),
// never in a release build. Expo Go cannot load @react-native-firebase, so
// real SMS OTP needs a dev or release build (`npm run ios` / `npm run android`).
const DEMO_LOGIN_ENABLED = __DEV__;
const DEMO_PHONE = "+91 99999 99999";

function firebaseErrorMessage(err: any, fallback: string): string {
  switch (err?.code) {
    case "auth/invalid-verification-code":
      return "Wrong code. Check the SMS and try again.";
    case "auth/session-expired":
    case "auth/code-expired":
      return "Code expired. Go back and request a new one.";
    case "auth/invalid-phone-number":
      return "That phone number is not valid.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a few minutes and try again.";
    default:
      return fallback;
  }
}

// ─── Component ────────────────────────────────────────────────────────────────
export function LoginScreen() {
  const [phone, setPhone] = useState("+91 ");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [loading, setLoading] = useState(false);
  const [confirmation, setConfirmation] = useState<any>(null);

  const handlePhoneChange = (text: string) => {
    if (!text.startsWith("+91")) {
      const clean = text.replace(/[^\d]/g, "");
      setPhone("+91 " + clean);
    } else {
      setPhone(text);
    }
  };

  const getFullPhoneNumber = () => {
    let clean = phone.replace(/[^\d+]/g, "");
    if (!clean.startsWith("+")) clean = "+" + clean;
    return clean;
  };

  // ── Send REAL SMS OTP via native Firebase ──────────────────────────────────
  const handleSendOtp = async () => {
    const fullPhone = getFullPhoneNumber();
    if (fullPhone.replace(/\D/g, "").length < 12) {
      Alert.alert("Invalid Number", "Please enter your 10-digit mobile number.");
      return;
    }

    if (!nativeAuth) {
      if (DEMO_LOGIN_ENABLED) {
        // Expo Go: no native Firebase, so no real SMS. Sign in as a labeled demo user.
        Alert.alert(
          "Demo mode (Expo Go)",
          "Expo Go cannot send real SMS codes. You will be signed in as a demo user. Use a dev build to test real OTP."
        );
        await verifyOtp(fullPhone, "demo");
      } else {
        Alert.alert("Phone login unavailable", "Phone sign-in is not available in this build.");
      }
      return;
    }

    setLoading(true);
    setOtp("");
    setConfirmation(null);
    try {
      const sendPromise = nativeAuth().signInWithPhoneNumber(fullPhone);
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("SMS request timed out")), 30000)
      );
      const confirmResult = await Promise.race([sendPromise, timeoutPromise]);
      setConfirmation(confirmResult);
      setStep("otp");
      Alert.alert("OTP Sent!", `A 6-digit code was sent to ${fullPhone}. Please check your SMS.`);
    } catch (err: any) {
      console.warn("sendOtp failed:", err);
      Alert.alert(
        "Could not send code",
        firebaseErrorMessage(err, "Check the number and your connection, then try again.")
      );
    } finally {
      setLoading(false);
    }
  };

  // ── Verify real OTP ────────────────────────────────────────────────────────
  const handleVerifyOtp = async () => {
    if (!otp.trim() || otp.trim().length < 6) {
      Alert.alert("Invalid Code", "Please enter the 6-digit code from SMS.");
      return;
    }

    if (!confirmation) {
      Alert.alert("No code sent", "Request a new code first.");
      setStep("phone");
      return;
    }

    setLoading(true);
    try {
      const result = await confirmation.confirm(otp.trim());
      const user = result?.user;
      if (!user) throw new Error("Verification returned no user");
      await verifyOtp(user.phoneNumber ?? getFullPhoneNumber(), otp.trim());
    } catch (err: any) {
      console.warn("verifyOtp failed:", err);
      Alert.alert("Could not verify", firebaseErrorMessage(err, "The code is incorrect. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  // ── Real Google Sign-In with Expo Go fallback ─────────────────────────────
  const handleGoogleSignIn = async () => {
    if (!nativeGoogleSignin || !nativeAuth) {
      // Expo Go has no native Google Sign-In.
      if (DEMO_LOGIN_ENABLED) {
        Alert.alert("Demo mode (Expo Go)", "Google sign-in needs a dev build. Signing in as a demo user.");
        await verifyOtp("expo.demo.user@secureway.safe", "demo");
      } else {
        Alert.alert("Google sign-in unavailable", "Google sign-in is not available in this build.");
      }
      return;
    }

    setLoading(true);
    try {
      await nativeGoogleSignin.hasPlayServices();
      const userInfo = await nativeGoogleSignin.signIn();
      const googleCredential = nativeAuth.GoogleAuthProvider.credential(userInfo.data?.idToken);
      const result = await nativeAuth().signInWithCredential(googleCredential);
      const identity = result?.user?.email || result?.user?.phoneNumber;
      if (!identity) throw new Error("Google sign-in returned no account");
      await verifyOtp(identity, "google-native");
    } catch (err: any) {
      console.error("Google Sign-In error:", err);
      if (err.code === "SIGN_IN_CANCELLED") {
        // User cancelled — no alert needed
      } else {
        Alert.alert("Google Sign-In Failed", err.message ?? "Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  // ── UI ─────────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        {/* Brand */}
        <View style={styles.brandContainer}>
          <View style={styles.logoBg}>
            <Ionicons name="shield" size={36} color="#0284c7" />
          </View>
          <Text style={styles.appName}>SecureWay</Text>
          <Text style={styles.tagline}>Personal Safety & Instant SOS Companion</Text>
        </View>

        {/* Card */}
        <View style={styles.card}>
          {step === "phone" ? (
            <>
              <Text style={styles.cardTitle}>Sign in to SecureWay</Text>
              <Text style={styles.cardSub}>Sign in with Google or your mobile number</Text>

              {!nativeAuth && DEMO_LOGIN_ENABLED && (
                <View style={styles.expoBadge}>
                  <Ionicons name="sparkles" size={13} color="#38bdf8" />
                  <Text style={styles.expoBadgeText}>Expo Go demo mode — no real SMS, signs in as demo user</Text>
                </View>
              )}

              {/* Google Sign-In */}
              <TouchableOpacity
                style={[styles.googleBtn, loading && styles.btnDisabled]}
                activeOpacity={0.85}
                onPress={handleGoogleSignIn}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="#ea4335" size="small" />
                ) : (
                  <Ionicons name="logo-google" size={18} color="#ea4335" />
                )}
                <Text style={styles.googleBtnText}>Continue with Google</Text>
              </TouchableOpacity>

              <View style={styles.dividerRow}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>OR PHONE OTP</Text>
                <View style={styles.dividerLine} />
              </View>

              <View style={styles.inputBox}>
                <Ionicons name="phone-portrait" size={18} color="#0284c7" />
                <TextInput
                  style={styles.input}
                  value={phone}
                  onChangeText={handlePhoneChange}
                  placeholder="+91 9876543210"
                  placeholderTextColor="#64748b"
                  keyboardType="phone-pad"
                  returnKeyType="send"
                  onSubmitEditing={handleSendOtp}
                />
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, loading && styles.btnDisabled]}
                activeOpacity={0.8}
                onPress={handleSendOtp}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <>
                    <Text style={styles.primaryBtnText}>Send OTP</Text>
                    <Ionicons name="arrow-forward" size={18} color="#ffffff" />
                  </>
                )}
              </TouchableOpacity>

              {DEMO_LOGIN_ENABLED && (
                <TouchableOpacity
                  style={styles.demoBtn}
                  activeOpacity={0.7}
                  onPress={() => {
                    void verifyOtp(DEMO_PHONE, "demo");
                  }}
                >
                  <Ionicons name="flash" size={15} color="#38bdf8" />
                  <Text style={styles.demoBtnText}>Quick Demo Bypass (dev only)</Text>
                </TouchableOpacity>
              )}
            </>
          ) : (
            <>
              <Text style={styles.cardTitle}>Verify Your Number</Text>
              <Text style={styles.cardSub}>
                OTP sent to {getFullPhoneNumber()} — check your SMS
              </Text>

              <View style={styles.inputBox}>
                <Ionicons name="lock-closed" size={18} color="#0284c7" />
                <TextInput
                  style={[styles.input, styles.otpInput]}
                  value={otp}
                  onChangeText={setOtp}
                  placeholder="• • • • • •"
                  placeholderTextColor="#64748b"
                  keyboardType="number-pad"
                  maxLength={6}
                  returnKeyType="done"
                  onSubmitEditing={handleVerifyOtp}
                  autoFocus
                />
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, (loading || otp.length < 6) && styles.btnDisabled]}
                activeOpacity={0.8}
                onPress={handleVerifyOtp}
                disabled={loading || otp.length < 6}
              >
                {loading ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.primaryBtnText}>Verify & Sign In</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.backBtn}
                onPress={() => { setStep("phone"); setOtp(""); setConfirmation(null); }}
              >
                <Text style={styles.backBtnText}>← Change phone number</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#090d16" },
  content: { flex: 1, padding: 24, justifyContent: "center" },
  brandContainer: { alignItems: "center", marginBottom: 28 },
  logoBg: {
    width: 72, height: 72, borderRadius: 36,
    backgroundColor: "rgba(2, 132, 199, 0.15)",
    alignItems: "center", justifyContent: "center",
    borderWidth: 2, borderColor: "rgba(2, 132, 199, 0.3)", marginBottom: 16,
  },
  appName: { color: "#f8fafc", fontSize: 28, fontWeight: "800", letterSpacing: -0.5 },
  tagline: { color: "#94a3b8", fontSize: 13, marginTop: 4, textAlign: "center" },
  card: {
    backgroundColor: "#131b2e", borderRadius: 24,
    padding: 24, borderWidth: 1, borderColor: "#1e293b",
  },
  cardTitle: { color: "#f8fafc", fontSize: 20, fontWeight: "700" },
  cardSub: { color: "#94a3b8", fontSize: 13, marginTop: 4, marginBottom: 14 },
  expoBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(56, 189, 248, 0.12)",
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 10,
    gap: 6,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.25)",
  },
  expoBadgeText: {
    color: "#38bdf8",
    fontSize: 12,
    fontWeight: "600",
  },
  googleBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    backgroundColor: "#ffffff", paddingVertical: 13, borderRadius: 16,
    gap: 10, marginBottom: 16,
  },
  googleBtnText: { color: "#0f172a", fontSize: 15, fontWeight: "600" },
  dividerRow: { flexDirection: "row", alignItems: "center", marginVertical: 12, gap: 10 },
  dividerLine: { flex: 1, height: 1, backgroundColor: "#1e293b" },
  dividerText: { color: "#64748b", fontSize: 10, fontWeight: "700", letterSpacing: 1 },
  inputBox: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: "#1e293b", borderRadius: 14,
    paddingHorizontal: 16, paddingVertical: 12, gap: 12, marginBottom: 16,
  },
  input: { flex: 1, color: "#f8fafc", fontSize: 16 },
  otpInput: { fontSize: 24, letterSpacing: 10, fontWeight: "700", textAlign: "center" },
  primaryBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    backgroundColor: "#0284c7", paddingVertical: 14,
    borderRadius: 16, gap: 8, minHeight: 50,
  },
  btnDisabled: { opacity: 0.5 },
  primaryBtnText: { color: "#ffffff", fontSize: 16, fontWeight: "700" },
  backBtn: { alignItems: "center", marginTop: 16, padding: 8 },
  backBtnText: { color: "#38bdf8", fontSize: 13 },
  demoBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: "rgba(56, 189, 248, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.25)",
    gap: 6,
  },
  demoBtnText: { color: "#38bdf8", fontSize: 13, fontWeight: "600" },
});
