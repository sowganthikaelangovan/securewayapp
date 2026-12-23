import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useEffect, useMemo } from "react";
import {
  Clock,
  Shield,
  ShieldCheck,
  ShieldAlert,
  MapPin,
  AlertTriangle,
  Users,
  Search,
  CheckCircle2,
  Navigation,
  RefreshCw,
  Hourglass,
  PlusCircle,
  Eye,
  Radio,
  ExternalLink,
  Check,
  Compass,
  ArrowRight,
  Sparkles,
  Info,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useSecureway } from "@/lib/secureway-store";
import {
  useSafeJourney,
  startSafeJourney,
  confirmSafeArrival,
  extendSafeJourney,
  triggerJourneyEmergency,
  cancelSafeJourney,
  bootstrapSafeJourneyStore,
} from "@/lib/safe-journey-store";
import { getCurrentLiveLocation, reverseGeocodeCoords } from "@/lib/location-service";
import { searchLocationCoordinates, calculateSafeRoutes, ComputedRoute } from "@/lib/maps-service";

export const Route = createFileRoute("/app/journey")({
  head: () => ({ meta: [{ title: "Safe Journey · SecureWay" }] }),
  component: SafeJourneyPage,
});

// Dev builds add 1 minute, so a missed check-in can be shown live in a demo.
const GRACE_OPTIONS = import.meta.env.DEV ? [1, 3, 5, 10] : [3, 5, 10, 15];
const DURATION_PRESETS = import.meta.env.DEV ? [1, 15, 30, 60] : [15, 30, 45, 60];

const ALERT_STATUS_LABEL = {
  pending: "Queued",
  sending: "Sending",
  sent: "Alert sent",
  failed: "Not delivered",
  cancelled: "Cancelled",
};

async function runJourneyAction(action: Promise<unknown>) {
  try {
    await action;
  } catch (err) {
    alert(err instanceof Error ? err.message : "Something went wrong. Please try again.");
  }
}

const QUICK_SUGGESTIONS = [
  { label: "Home", query: "Home Residency" },
  { label: "Office", query: "Tech Park Central" },
  { label: "Metro", query: "Central Metro Station" },
  { label: "Hospital", query: "City General Hospital" },
];

function SafeJourneyPage() {
  const { user, contacts } = useSecureway();
  const {
    activeJourney,
    remainingSeconds,
    graceRemainingSeconds,
    progressRatio,
    isAwaitingConfirmation,
    isGracePeriod,
    isEmergency,
    isServerWatched,
    alerts,
  } = useSafeJourney();

  // Pick up a journey that was running before a page reload
  useEffect(() => {
    void bootstrapSafeJourneyStore();
  }, []);

  // Setup form state
  const [originAddress, setOriginAddress] = useState<string>("Acquiring current GPS...");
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

  const [loadingOrigin, setLoadingOrigin] = useState(false);
  const [searchingRoute, setSearchingRoute] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [extendOpen, setExtendOpen] = useState(false);
  const [mapImageError, setMapImageError] = useState(false);

  useEffect(() => {
    initOrigin();
    if (contacts.length > 0) {
      setSelectedContactIds(contacts.map((c) => c.id));
    }
  }, [contacts]);

  const initOrigin = async () => {
    setLoadingOrigin(true);
    try {
      const loc = await getCurrentLiveLocation();
      if (loc) {
        setOriginCoords(loc);
        const addr = await reverseGeocodeCoords(loc.lat, loc.lng);
        setOriginAddress(addr);
      } else {
        setOriginAddress("Unable to determine current GPS position");
      }
    } catch {
      setOriginAddress("GPS acquisition error");
    } finally {
      setLoadingOrigin(false);
    }
  };

  const executeSearch = async (targetText: string) => {
    if (!targetText.trim()) return;
    setSearchingRoute(true);
    setMapImageError(false);
    try {
      const origin = originCoords || { lat: user?.lat || 12.9716, lng: user?.lng || 77.5946 };
      const resolved = await searchLocationCoordinates(targetText);

      if (!resolved) {
        alert("Destination coordinates could not be resolved. Please try a more specific address or landmark.");
        return;
      }

      setSelectedDestination({
        name: resolved.formattedAddress,
        lat: resolved.lat,
        lng: resolved.lng,
      });

      const calculated = await calculateSafeRoutes(origin, { lat: resolved.lat, lng: resolved.lng });
      if (calculated.length > 0) {
        setComputedRoute(calculated[0]);
        setDurationMinutes(Math.max(15, Math.ceil(calculated[0].durationMins * 1.2)));
      }
    } catch (err: any) {
      alert(err.message || "Failed to calculate route.");
    } finally {
      setSearchingRoute(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeSearch(destinationInput);
  };

  const handleQuickSelect = (query: string) => {
    setDestinationInput(query);
    void executeSearch(query);
  };

  const toggleContact = (id: string) => {
    setSelectedContactIds((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  };

  const toggleAllContacts = () => {
    if (selectedContactIds.length === contacts.length) {
      setSelectedContactIds([]);
    } else {
      setSelectedContactIds(contacts.map((c) => c.id));
    }
  };

  const handleStart = async () => {
    if (!selectedDestination || !originCoords) {
      alert("Please search and select a destination before starting your journey.");
      return;
    }

    setSubmitting(true);
    try {
      await startSafeJourney({
        user: {
          id: user?.id || "guest-user",
          name: user?.name || "SecureWay user",
          phone: user?.phone || "",
        },
        startName: originAddress,
        startLat: originCoords.lat,
        startLng: originCoords.lng,
        destinationName: selectedDestination.name,
        destinationLat: selectedDestination.lat,
        destinationLng: selectedDestination.lng,
        routeGeometry: computedRoute?.routeCoordinates,
        estimatedDurationMinutes: durationMinutes,
        gracePeriodMinutes,
        emergencyContacts: contacts.filter((c) => selectedContactIds.includes(c.id)),
        shareLiveLocation,
      });
    } catch (err: any) {
      alert(err.message || "Failed to start safe journey.");
    } finally {
      setSubmitting(false);
    }
  };

  const formatTimer = (totalSecs: number) => {
    const hours = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;
    if (hours > 0) {
      return `${hours.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
    }
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  const expectedArrivalFormatted = useMemo(() => {
    return new Date(Date.now() + durationMinutes * 60 * 1000).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  }, [durationMinutes]);

  const mapboxToken =
    (typeof import.meta !== "undefined" && (import.meta as any).env?.VITE_MAPBOX_ACCESS_TOKEN) || "";

  // Mapbox Static URL generator
  const staticMapUrl = useMemo(() => {
    if (!originCoords || !selectedDestination || !mapboxToken) return null;
    const oLng = originCoords.lng.toFixed(5);
    const oLat = originCoords.lat.toFixed(5);
    const dLng = selectedDestination.lng.toFixed(5);
    const dLat = selectedDestination.lat.toFixed(5);
    return `https://api.mapbox.com/styles/v1/mapbox/dark-v11/static/pin-s-a+0891DB(${oLng},${oLat}),pin-s-b+EF4444(${dLng},${dLat})/auto/640x360@2x?access_token=${mapboxToken}&padding=40`;
  }, [originCoords, selectedDestination, mapboxToken]);

  return (
    <AppShell maxWidth="max-w-6xl" title="Safe Journey">
      <div className="w-full text-[#F8FAFC]">
        {/* =========================================================================
            HEADER SECTION (Requirements: Title, Subtitle, Protected status badge, Shield icon)
           ========================================================================= */}
        <header className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-[#1E293B]">
          <div className="flex items-center gap-3">
            <div className="size-11 rounded-xl bg-[#0891DB]/10 border border-[#0891DB]/20 text-[#0891DB] flex items-center justify-center shrink-0 shadow-sm">
              <Shield className="size-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#F8FAFC]">Safe Journey</h1>
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono tracking-wider uppercase bg-[#172338] text-[#94A3B8] border border-[#1E293B]">
                  v2.4
                </span>
              </div>
              <p className="text-xs sm:text-sm text-[#94A3B8] mt-0.5">
                Dead Man’s Switch Configuration & Automated Escalation
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {activeJourney ? (
              <div
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold border ${
                  isEmergency
                    ? "bg-[#EF4444]/15 border-[#EF4444]/30 text-[#EF4444]"
                    : isGracePeriod
                    ? "bg-amber-500/15 border-amber-500/30 text-amber-400"
                    : isAwaitingConfirmation
                    ? "bg-amber-500/15 border-amber-500/30 text-amber-400"
                    : "bg-[#10B981]/15 border-[#10B981]/30 text-[#10B981]"
                }`}
              >
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-current opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-current"></span>
                </span>
                <span>
                  {isEmergency
                    ? "EMERGENCY ESCALATED"
                    : isGracePeriod
                    ? "GRACE PERIOD ACTIVE"
                    : isAwaitingConfirmation
                    ? "CHECK-IN REQUIRED"
                    : "MONITORING ACTIVE"}
                </span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[#10B981]/10 border border-[#10B981]/25 text-[#10B981]">
                <span className="size-2 rounded-full bg-[#10B981]"></span>
                <span>PROTECTION READY</span>
              </div>
            )}
          </div>
        </header>

        {/* =========================================================================
            ACTIVE JOURNEY WEB MONITORING DASHBOARD (When activeJourney exists)
           ========================================================================= */}
        {activeJourney ? (
          <div className="space-y-6">
            {/* Mission Control Top Ribbon */}
            <div className="bg-[#111B2E] border border-[#1E293B] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-sm">
              <div className="flex items-center gap-3">
                <div
                  className={`size-3 rounded-full ${
                    isEmergency
                      ? "bg-[#EF4444] animate-ping"
                      : isGracePeriod
                      ? "bg-amber-400 animate-pulse"
                      : "bg-[#10B981] animate-pulse"
                  }`}
                />
                <div className="text-xs">
                  <span className="text-[#94A3B8]">Session: </span>
                  <span className="font-mono font-medium text-[#F8FAFC]">
                    {activeJourney.id.slice(0, 12)}...
                  </span>
                  <span className="mx-2 text-[#1E293B]">|</span>
                  <span className="text-[#94A3B8]">Automatic alert: </span>
                  <span className={`font-medium ${isServerWatched ? "text-[#10B981]" : "text-[#EF4444]"}`}>
                    {isServerWatched ? "On" : "Off"}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    if (confirm("Are you sure you want to abort and cancel this safe journey?")) {
                      void runJourneyAction(cancelSafeJourney(activeJourney.id));
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#172338] transition-colors cursor-pointer"
                >
                  Cancel Journey
                </button>
              </div>
            </div>

            {!isServerWatched && (
              <div role="alert" className="flex gap-3 rounded-2xl border border-[#EF4444]/40 bg-[#7F1D1D] p-4 text-sm text-white">
                <AlertTriangle className="size-5 shrink-0" />
                <p>
                  <strong>Your contacts will not be alerted automatically.</strong> SecureWay could not
                  reach its server, so this is only a timer on your phone. Tell someone about your trip.
                </p>
              </div>
            )}

            {isEmergency && alerts.length > 0 && (
              <div role="status" className="rounded-2xl border border-[#EF4444]/40 bg-[#111B2E] p-4 space-y-2">
                <h3 className="text-sm font-bold text-[#F8FAFC]">Emergency messages</h3>
                {alerts.map((a, i) => (
                  <div key={i} className="flex justify-between text-sm">
                    <span className="text-[#F8FAFC]">{a.contactName}</span>
                    <span
                      className={
                        a.status === "sent"
                          ? "text-[#10B981]"
                          : a.status === "failed"
                          ? "text-[#EF4444]"
                          : "text-amber-400"
                      }
                    >
                      {ALERT_STATUS_LABEL[a.status]}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Dashboard 2-Column Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* LEFT COLUMN: Command & Check-in Panel */}
              <div className="lg:col-span-5 space-y-6">
                {/* Countdown Card (Matches Reference Image 2 Concept) */}
                <div className="bg-[#111B2E] border border-[#1E293B] rounded-2xl p-6 text-center shadow-sm relative overflow-hidden">
                  <div className="flex items-center justify-center gap-1.5 text-xs uppercase tracking-wider text-[#94A3B8] font-semibold">
                    <Hourglass className="size-3.5 text-[#0891DB]" />
                    <span>
                      {isGracePeriod
                        ? "Grace Period Remaining"
                        : isAwaitingConfirmation
                        ? "Arrival Check-in Due"
                        : "Time Remaining"}
                    </span>
                  </div>

                  {/* Digital Clock Display */}
                  <div
                    className={`font-mono text-5xl sm:text-6xl font-black my-5 tracking-widest tabular-nums ${
                      isEmergency
                        ? "text-[#EF4444]"
                        : isGracePeriod
                        ? "text-amber-400"
                        : "text-[#F8FAFC]"
                    }`}
                  >
                    {isGracePeriod ? formatTimer(graceRemainingSeconds) : formatTimer(remainingSeconds)}
                  </div>

                  {/* Progress Bar */}
                  <div className="w-full bg-[#172338] rounded-full h-2.5 overflow-hidden mb-6 border border-[#1E293B]">
                    <div
                      className={`h-full transition-all duration-1000 ${
                        isEmergency
                          ? "bg-[#EF4444]"
                          : isGracePeriod
                          ? "bg-amber-400"
                          : "bg-[#10B981]"
                      }`}
                      style={{ width: `${Math.round(progressRatio * 100)}%` }}
                    />
                  </div>

                  {/* Circular I'm Safe Pulse Check-in Button */}
                  <div className="py-2">
                    <button
                      onClick={() => runJourneyAction(confirmSafeArrival(activeJourney.id))}
                      className="group inline-flex flex-col items-center gap-2 cursor-pointer focus:outline-none"
                    >
                      <div className="relative size-24 rounded-full bg-[#10B981]/15 border-2 border-[#10B981] text-[#10B981] flex items-center justify-center group-hover:scale-105 active:scale-95 transition-all duration-200 shadow-lg">
                        <span className="absolute inset-0 rounded-full border border-[#10B981]/40 animate-ping opacity-60"></span>
                        <ShieldCheck className="size-11" />
                      </div>
                      <span className="font-bold text-[#10B981] text-sm group-hover:text-emerald-400">
                        I'm Safe
                      </span>
                    </button>
                  </div>

                  <p className="text-xs text-[#94A3B8] mt-4 max-w-xs mx-auto leading-relaxed">
                    If you don't check in before the countdown ends, we'll notify your emergency contacts with your live GPS coordinates to ensure your safety.
                  </p>
                </div>

                {/* Differentiated Actions Card */}
                <div className="bg-[#111B2E] border border-[#1E293B] rounded-2xl p-5 space-y-3 shadow-sm">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#94A3B8]">Journey Actions</h3>

                  {/* Primary Arrival Button */}
                  <button
                    onClick={() => runJourneyAction(confirmSafeArrival(activeJourney.id))}
                    className="w-full rounded-xl bg-[#10B981] hover:bg-[#0ea571] text-white font-bold py-3.5 text-sm shadow-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <CheckCircle2 className="size-4" />
                    I’ve Arrived Safely
                  </button>

                  <div className="grid grid-cols-2 gap-3">
                    {/* Extend Journey Action */}
                    <button
                      onClick={() => setExtendOpen(true)}
                      className="w-full rounded-xl bg-[#172338] hover:bg-[#1E2E4A] border border-[#1E293B] text-amber-400 font-semibold py-3 text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <PlusCircle className="size-4" />
                      Extend Journey
                    </button>

                    {/* Emergency SOS Action */}
                    <button
                      onClick={() => {
                        if (confirm("EMERGENCY CONFIRMATION:\n\nTrigger immediate SOS escalation and broadcast your live coordinates to guardians?")) {
                          void runJourneyAction(triggerJourneyEmergency(activeJourney.id));
                        }
                      }}
                      className="w-full rounded-xl bg-[#EF4444] hover:bg-[#dc2626] text-white font-bold py-3 text-xs flex items-center justify-center gap-2 shadow transition-colors cursor-pointer"
                    >
                      <AlertTriangle className="size-4" />
                      Emergency SOS
                    </button>
                  </div>
                </div>
              </div>

              {/* RIGHT COLUMN: Live Route & Guardian Telemetry */}
              <div className="lg:col-span-7 space-y-6">
                {/* Live Route Visualizer Card */}
                <div className="bg-[#111B2E] border border-[#1E293B] rounded-2xl p-5 space-y-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="size-8 rounded-lg bg-[#0891DB]/10 text-[#0891DB] flex items-center justify-center">
                        <Navigation className="size-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-[#F8FAFC]">Live Corridor Tracking</h3>
                        <p className="text-[11px] text-[#94A3B8]">Real-time encrypted waypoint monitoring</p>
                      </div>
                    </div>

                    {activeJourney.shareLiveLocation && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#10B981]/10 text-[#10B981] border border-[#10B981]/25">
                        <Radio className="size-3.5 animate-pulse" />
                        <span>GPS Streaming Active</span>
                      </div>
                    )}
                  </div>

                  {/* Dark Map Visualizer Box */}
                  <div className="relative h-64 w-full rounded-xl overflow-hidden border border-[#1E293B] bg-[#0B1120]">
                    {/* Render Mapbox static map if available */}
                    {activeJourney.destinationLat && activeJourney.startLat && !mapImageError ? (
                      <img
                        src={`https://api.mapbox.com/styles/v1/mapbox/dark-v11/static/pin-s-a+0891DB(${activeJourney.startLng.toFixed(4)},${activeJourney.startLat.toFixed(4)}),pin-s-b+EF4444(${activeJourney.destinationLng.toFixed(4)},${activeJourney.destinationLat.toFixed(4)})/auto/680x340@2x?access_token=${mapboxToken}&padding=40`}
                        alt="Active Journey Map"
                        onError={() => setMapImageError(true)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      /* Fallback Dark Radar Corridor Visualizer */
                      <div className="absolute inset-0 flex flex-col items-center justify-center p-6 bg-gradient-to-br from-[#0B1120] via-[#111B2E] to-[#0B1120]">
                        <div
                          className="absolute inset-0 opacity-20"
                          style={{
                            backgroundImage: `radial-gradient(circle at center, #0891DB 1px, transparent 1px)`,
                            backgroundSize: "24px 24px",
                          }}
                        />
                        <div className="relative z-10 text-center space-y-3">
                          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#172338] border border-[#1E293B] text-xs text-[#94A3B8]">
                            <Compass className="size-3.5 text-[#0891DB] animate-spin" />
                            <span>GPS Corridor Monitored</span>
                          </div>
                          <p className="text-sm font-semibold text-[#F8FAFC]">
                            {activeJourney.destinationName}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Overlay Route Info Tag */}
                    <div className="absolute bottom-3 left-3 z-20 flex items-center gap-2">
                      <a
                        href={`https://www.google.com/maps/dir/?api=1&origin=${activeJourney.startLat},${activeJourney.startLng}&destination=${activeJourney.destinationLat},${activeJourney.destinationLng}&travelmode=walking`}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2.5 py-1.5 rounded-lg bg-[#0B1120]/80 backdrop-blur-md border border-[#1E293B] text-[11px] font-medium text-[#F8FAFC] hover:text-[#0891DB] flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <ExternalLink className="size-3" />
                        Open Navigation
                      </a>
                    </div>
                  </div>

                  {/* Telemetry Metrics Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2">
                    <div className="bg-[#172338] border border-[#1E293B] rounded-xl p-3">
                      <span className="text-[10px] font-semibold uppercase text-[#94A3B8]">Destination</span>
                      <p className="text-xs font-semibold text-[#F8FAFC] truncate mt-0.5" title={activeJourney.destinationName}>
                        {activeJourney.destinationName}
                      </p>
                    </div>

                    <div className="bg-[#172338] border border-[#1E293B] rounded-xl p-3">
                      <span className="text-[10px] font-semibold uppercase text-[#94A3B8]">Expected Arrival</span>
                      <p className="text-xs font-semibold text-[#F8FAFC] mt-0.5">
                        {new Date(activeJourney.expectedArrivalAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </p>
                    </div>

                    <div className="bg-[#172338] border border-[#1E293B] rounded-xl p-3 col-span-2 sm:col-span-1">
                      <span className="text-[10px] font-semibold uppercase text-[#94A3B8]">Grace Window</span>
                      <p className="text-xs font-semibold text-amber-400 mt-0.5">
                        {activeJourney.gracePeriodMinutes} mins escalation
                      </p>
                    </div>
                  </div>
                </div>

                {/* Notified Emergency Guardians Roster */}
                <div className="bg-[#111B2E] border border-[#1E293B] rounded-2xl p-5 space-y-3 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="size-8 rounded-lg bg-purple-500/10 text-purple-400 flex items-center justify-center">
                        <Users className="size-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-[#F8FAFC]">Armed Emergency Guardians</h3>
                        <p className="text-[11px] text-[#94A3B8]">Get a message with your last location if you miss the check-in</p>
                      </div>
                    </div>
                    <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-[#172338] text-[#94A3B8] border border-[#1E293B]">
                      {activeJourney.emergencyContactIds.length} armed
                    </span>
                  </div>

                  <div className="space-y-2 pt-1">
                    {contacts
                      .filter((c) => activeJourney.emergencyContactIds.includes(c.id))
                      .map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center justify-between p-3 rounded-xl bg-[#172338] border border-[#1E293B]"
                        >
                          <div className="flex items-center gap-3">
                            <div className="size-7 rounded-full bg-[#0891DB]/20 text-[#0891DB] text-xs font-bold flex items-center justify-center">
                              {c.name.charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <p className="text-xs font-semibold text-[#F8FAFC]">{c.name}</p>
                              <p className="text-[11px] text-[#94A3B8]">{c.phone} • {c.relation}</p>
                            </div>
                          </div>
                          <span className="text-[11px] font-semibold text-[#10B981] flex items-center gap-1">
                            <Check className="size-3" /> Armed
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            </div>

            {/* EXTEND JOURNEY MODAL DIALOG */}
            {extendOpen && (
              <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="w-full max-w-sm rounded-2xl bg-[#111B2E] border border-[#1E293B] p-6 shadow-2xl space-y-4 text-center">
                  <div className="size-12 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center mx-auto">
                    <PlusCircle className="size-6" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-[#F8FAFC]">Extend Journey Time</h3>
                    <p className="text-xs text-[#94A3B8] mt-1">
                      Running late or in slow traffic? Add extra minutes to your expected arrival deadline.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 pt-2">
                    {[5, 10, 15, 30].map((mins) => (
                      <button
                        key={mins}
                        onClick={() => {
                          void runJourneyAction(extendSafeJourney(activeJourney.id, mins));
                          setExtendOpen(false);
                        }}
                        className="py-3 rounded-xl bg-[#172338] hover:bg-[#0891DB]/20 border border-[#1E293B] hover:border-[#0891DB]/40 text-[#F8FAFC] font-bold text-sm transition-colors cursor-pointer"
                      >
                        +{mins} Mins
                      </button>
                    ))}
                  </div>

                  <button
                    onClick={() => setExtendOpen(false)}
                    className="w-full py-2.5 rounded-xl border border-[#1E293B] text-xs font-semibold text-[#94A3B8] hover:text-[#F8FAFC] transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* ARRIVAL CONFIRMATION MODAL (Requirements: "Have you reached your destination safely?", YES I'M SAFE, I NEED HELP) */}
            {(isAwaitingConfirmation || isGracePeriod) && (
              <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex flex-col justify-center items-center p-4">
                <div className="w-full max-w-md space-y-4">
                  {/* Push notification banner style (Matches Reference Image 1) */}
                  <div className="rounded-2xl bg-[#172338] border border-[#1E293B] text-[#F8FAFC] p-3.5 shadow-xl flex items-center gap-3">
                    <div className="size-10 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center shrink-0">
                      <ShieldCheck className="size-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-center">
                        <p className="text-xs font-bold text-[#F8FAFC]">Check-in update: Required</p>
                        <p className="text-[10px] text-[#94A3B8]">now</p>
                      </div>
                      <p className="text-xs text-[#94A3B8] truncate">
                        Expected arrival reached. Confirm safety before timer expires.
                      </p>
                    </div>
                  </div>

                  {/* Main Confirmation Card */}
                  <div className="rounded-3xl bg-[#111B2E] border border-[#1E293B] p-6 sm:p-7 shadow-2xl text-center space-y-4">
                    <h2 className="text-2xl font-black text-[#F8FAFC]">Have you reached your destination safely?</h2>
                    <p className="text-xs text-[#94A3B8] leading-relaxed">
                      SecureWay is checking in to verify you arrived safely. If you do not respond before the timer expires, emergency escalation is automatically dispatched.
                    </p>

                    <div className="inline-flex items-center gap-2 bg-amber-500/10 border border-amber-500/25 px-4 py-2 rounded-full text-amber-400 text-xs font-bold font-mono">
                      <Hourglass className="size-4 animate-pulse" />
                      <span>DEAD MAN'S SWITCH: {formatTimer(graceRemainingSeconds)}</span>
                    </div>

                    <div className="space-y-3 pt-3">
                      {/* YES, I'M SAFE */}
                      <button
                        onClick={() => runJourneyAction(confirmSafeArrival(activeJourney.id))}
                        className="w-full py-3.5 rounded-xl bg-[#10B981] hover:bg-[#0ea571] text-white font-bold text-base flex items-center justify-center gap-2 shadow-lg transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="size-5" />
                        YES, I'M SAFE
                      </button>

                      {/* I NEED HELP / EMERGENCY SOS */}
                      <button
                        onClick={() => runJourneyAction(triggerJourneyEmergency(activeJourney.id))}
                        className="w-full py-3.5 rounded-xl bg-[#EF4444] hover:bg-[#dc2626] text-white font-bold text-base flex items-center justify-center gap-2 shadow-lg transition-colors cursor-pointer"
                      >
                        <AlertTriangle className="size-5" />
                        I NEED HELP (Alert Friends)
                      </button>

                      {/* UNSURE, STAY ALERT */}
                      <button
                        onClick={() => runJourneyAction(extendSafeJourney(activeJourney.id, 10))}
                        className="w-full py-2.5 rounded-xl bg-[#172338] border border-[#1E293B] hover:bg-[#1E2E4A] text-[#94A3B8] hover:text-[#F8FAFC] font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <Eye className="size-3.5" />
                        Unsure, stay alert (+10 mins)
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* =========================================================================
              REDESIGNED SETUP PAGE (2-COLUMN MODERN SAAS DASHBOARD)
             ========================================================================= */
          <div className="space-y-6">
            {/* Top Security Protocol Banner */}
            <div className="bg-[#111B2E] border border-[#1E293B] rounded-2xl p-4 sm:p-5 flex items-start gap-4 shadow-sm">
              <div className="size-9 rounded-xl bg-[#0891DB]/10 text-[#0891DB] flex items-center justify-center shrink-0 mt-0.5">
                <Clock className="size-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#0891DB]">
                  Autonomous Dead Man's Switch Safety Protocol
                </h2>
                <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
                  Configure your starting point, destination, and expected journey duration. If you do not confirm safe arrival within the selected grace period, SecureWay's server automatically initiates emergency escalation, sending your last known GPS coordinates and live route to your emergency guardians.
                </p>
              </div>
            </div>

            {/* Desktop 2-Column Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* =====================================================================
                  LEFT COLUMN – JOURNEY CONFIGURATION (lg:col-span-7)
                 ===================================================================== */}
              <div className="lg:col-span-7 space-y-6">
                {/* SECTION 1: Starting Location */}
                <section className="bg-[#111B2E] border border-[#1E293B] rounded-2xl p-5 space-y-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="size-8 rounded-lg bg-[#0891DB]/10 text-[#0891DB] flex items-center justify-center">
                        <Navigation className="size-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-[#F8FAFC]">Starting Location</h3>
                        <p className="text-[11px] text-[#94A3B8]">Origin telemetry source</p>
                      </div>
                    </div>

                    <button
                      onClick={initOrigin}
                      disabled={loadingOrigin}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#0891DB] bg-[#172338] hover:bg-[#1E2E4A] border border-[#1E293B] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`size-3.5 ${loadingOrigin ? "animate-spin" : ""}`} />
                      <span>{loadingOrigin ? "Acquiring..." : "Refresh Location"}</span>
                    </button>
                  </div>

                  <div className="bg-[#172338] border border-[#1E293B] rounded-xl p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-medium text-[#F8FAFC] leading-snug">
                        {originAddress}
                      </p>
                    </div>

                    {originCoords ? (
                      <div className="flex items-center gap-2 pt-1 border-t border-[#1E293B]/70">
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-mono bg-[#10B981]/10 text-[#10B981] border border-[#10B981]/25">
                          <span className="size-1.5 rounded-full bg-[#10B981] animate-pulse"></span>
                          GPS Locked · {originCoords.lat.toFixed(4)}°, {originCoords.lng.toFixed(4)}°
                        </span>
                        <span className="text-[11px] text-[#94A3B8]">High accuracy (~5m)</span>
                      </div>
                    ) : (
                      <span className="text-[11px] text-amber-400">Waiting for GPS lock...</span>
                    )}
                  </div>
                </section>

                {/* SECTION 2: Destination */}
                <section className="bg-[#111B2E] border border-[#1E293B] rounded-2xl p-5 space-y-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="size-8 rounded-lg bg-[#EF4444]/10 text-[#EF4444] flex items-center justify-center">
                        <MapPin className="size-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-[#F8FAFC]">Destination</h3>
                        <p className="text-[11px] text-[#94A3B8]">Target arrival waypoint</p>
                      </div>
                    </div>
                  </div>

                  {/* Modern Search Input */}
                  <form onSubmit={handleSearchSubmit} className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="size-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
                      <input
                        type="text"
                        placeholder="Search street address, venue, or metro station..."
                        value={destinationInput}
                        onChange={(e) => setDestinationInput(e.target.value)}
                        className="w-full rounded-xl bg-[#172338] border border-[#1E293B] pl-10 pr-4 py-2.5 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/60 focus:outline-none focus:border-[#0891DB] transition-colors"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={searchingRoute || !destinationInput.trim()}
                      className="px-4 py-2.5 rounded-xl bg-[#0891DB] hover:bg-[#0780c2] text-[#F8FAFC] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Search className="size-3.5" />
                      <span>{searchingRoute ? "Calculating..." : "Find Route"}</span>
                    </button>
                  </form>

                  {/* Recently Selected / Autocomplete Chips */}
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-semibold uppercase text-[#94A3B8] tracking-wider">
                      Quick Suggestions & Recent Destinations
                    </span>
                    <div className="flex flex-wrap gap-2 pt-0.5">
                      {QUICK_SUGGESTIONS.map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          onClick={() => handleQuickSelect(item.query)}
                          className="px-3 py-1.5 rounded-lg bg-[#172338] hover:bg-[#1E2E4A] border border-[#1E293B] hover:border-[#0891DB]/40 text-xs text-[#94A3B8] hover:text-[#F8FAFC] transition-colors cursor-pointer"
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Confirmed Selected Destination Card */}
                  {selectedDestination && (
                    <div className="p-4 rounded-xl bg-[#172338] border border-[#10B981]/30 text-xs space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2">
                          <CheckCircle2 className="size-4 text-[#10B981] shrink-0 mt-0.5" />
                          <div>
                            <span className="text-[10px] font-semibold uppercase text-[#10B981] tracking-wider">
                              Verified Target Waypoint
                            </span>
                            <p className="text-xs font-semibold text-[#F8FAFC] mt-0.5">
                              {selectedDestination.name}
                            </p>
                          </div>
                        </div>
                      </div>

                      {computedRoute && (
                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#1E293B] text-[11px]">
                          <div>
                            <span className="text-[#94A3B8]">Est. Distance</span>
                            <p className="font-semibold text-[#F8FAFC]">{computedRoute.distance}</p>
                          </div>
                          <div>
                            <span className="text-[#94A3B8]">Walk Duration</span>
                            <p className="font-semibold text-[#F8FAFC]">{computedRoute.duration}</p>
                          </div>
                          <div>
                            <span className="text-[#94A3B8]">Safety Score</span>
                            <p className="font-semibold text-[#10B981]">
                              🛡️ {computedRoute.safetyScore}%
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* SECTION 3: Journey Duration */}
                <section className="bg-[#111B2E] border border-[#1E293B] rounded-2xl p-5 space-y-3 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="size-8 rounded-lg bg-[#0891DB]/10 text-[#0891DB] flex items-center justify-center">
                        <Clock className="size-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-[#F8FAFC]">Journey Duration</h3>
                        <p className="text-[11px] text-[#94A3B8]">Expected transit interval</p>
                      </div>
                    </div>

                    <div className="px-3 py-1 rounded-lg bg-[#172338] border border-[#1E293B] text-xs font-semibold text-[#0891DB]">
                      Expected Arrival: ~{expectedArrivalFormatted}
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-2.5 pt-1">
                    {DURATION_PRESETS.map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setDurationMinutes(mins)}
                        className={`py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          durationMinutes === mins
                            ? "bg-[#0891DB] text-white border-[#0891DB] shadow-sm"
                            : "bg-[#172338] border-[#1E293B] text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E2E4A]"
                        }`}
                      >
                        {mins} Mins
                      </button>
                    ))}
                  </div>

                  <p className="text-[11px] text-[#94A3B8]">
                    Calculated arrival deadline:{" "}
                    <span className="text-[#F8FAFC] font-medium">{expectedArrivalFormatted}</span> (includes traffic buffer).
                  </p>
                </section>

                {/* SECTION 4: Grace Period */}
                <section className="bg-[#111B2E] border border-[#1E293B] rounded-2xl p-5 space-y-3 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="size-8 rounded-lg bg-amber-500/10 text-amber-400 flex items-center justify-center">
                        <Hourglass className="size-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-[#F8FAFC]">Dead Man's Switch Grace Period</h3>
                        <p className="text-[11px] text-[#94A3B8]">Safe response window before escalation</p>
                      </div>
                    </div>

                    <span className="text-xs font-bold text-amber-400 bg-amber-500/10 px-2.5 py-1 rounded-lg border border-amber-500/25">
                      {gracePeriodMinutes} mins window
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-2.5 pt-1">
                    {GRACE_OPTIONS.map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setGracePeriodMinutes(mins)}
                        className={`py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          gracePeriodMinutes === mins
                            ? "bg-[#172338] border-[#0891DB] text-[#0891DB] font-extrabold shadow-sm"
                            : "bg-[#172338] border-[#1E293B] text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E2E4A]"
                        }`}
                      >
                        {mins} Mins
                      </button>
                    ))}
                  </div>

                  {/* Escalation Process Explanation Box */}
                  <div className="bg-[#172338]/60 border border-[#1E293B] rounded-xl p-3 text-xs text-[#94A3B8] leading-relaxed flex items-start gap-2.5">
                    <ShieldAlert className="size-4 text-amber-400 shrink-0 mt-0.5" />
                    <p>
                      <strong className="text-[#F8FAFC]">Automatic Escalation:</strong> When the expected arrival time is reached, you will be prompted to confirm your safety. If you do not respond before this {gracePeriodMinutes}-minute grace window ends, SecureWay automatically triggers emergency escalation, notifies your selected contacts, and shares your live coordinates.
                    </p>
                  </div>
                </section>
              </div>

              {/* =====================================================================
                  RIGHT COLUMN – SAFETY SETTINGS & MAP (lg:col-span-5)
                 ===================================================================== */}
              <div className="lg:col-span-5 space-y-6">
                {/* SECTION 1: Journey Map */}
                <section className="bg-[#111B2E] border border-[#1E293B] rounded-2xl p-5 space-y-3 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="size-8 rounded-lg bg-[#0891DB]/10 text-[#0891DB] flex items-center justify-center">
                        <Compass className="size-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-[#F8FAFC]">Journey Route</h3>
                        <p className="text-[11px] text-[#94A3B8]">Visual route corridor</p>
                      </div>
                    </div>

                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#172338] text-[#94A3B8] border border-[#1E293B]">
                      {computedRoute ? "Corridor Ready" : "Awaiting Destination"}
                    </span>
                  </div>

                  {/* Interactive Map Visualizer Container */}
                  <div className="relative h-60 w-full rounded-xl overflow-hidden border border-[#1E293B] bg-[#0B1120]">
                    {staticMapUrl && !mapImageError ? (
                      <img
                        src={staticMapUrl}
                        alt="Journey Route Map"
                        onError={() => setMapImageError(true)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      /* High-tech Dark Radar Vector Visualization */
                      <div className="absolute inset-0 flex flex-col items-center justify-center p-6 bg-gradient-to-br from-[#0B1120] via-[#111B2E] to-[#0B1120]">
                        <div
                          className="absolute inset-0 opacity-20"
                          style={{
                            backgroundImage: `
                              linear-gradient(to right, #1E293B 1px, transparent 1px),
                              linear-gradient(to bottom, #1E293B 1px, transparent 1px)
                            `,
                            backgroundSize: "28px 28px",
                          }}
                        />

                        {/* Radar Range Rings */}
                        <div className="absolute size-44 rounded-full border border-[#0891DB]/20" />
                        <div className="absolute size-28 rounded-full border border-[#0891DB]/20" />

                        {/* Origin & Destination Nodes */}
                        <div className="relative z-10 w-full max-w-[220px] flex items-center justify-between">
                          <div className="flex flex-col items-center gap-1">
                            <div className="size-5 rounded-full bg-[#0891DB] ring-4 ring-[#0891DB]/20 animate-pulse" />
                            <span className="text-[10px] font-bold text-[#0891DB]">Origin</span>
                          </div>

                          <div className="flex-1 h-0.5 mx-2 border-b-2 border-dashed border-[#0891DB]/50 relative">
                            <span className="absolute -top-3 left-1/2 -translate-x-1/2 text-[9px] text-[#94A3B8] font-mono">
                              {computedRoute?.distance || "Direct"}
                            </span>
                          </div>

                          <div className="flex flex-col items-center gap-1">
                            <div className="size-5 rounded-full bg-[#EF4444] ring-4 ring-[#EF4444]/20" />
                            <span className="text-[10px] font-bold text-[#EF4444]">Target</span>
                          </div>
                        </div>

                        <p className="relative z-10 text-[11px] text-[#94A3B8] mt-6 text-center">
                          {selectedDestination ? selectedDestination.name : "Search destination to plot pedestrian corridor"}
                        </p>
                      </div>
                    )}

                    {/* Quick navigation link */}
                    {selectedDestination && originCoords && (
                      <div className="absolute bottom-2.5 right-2.5 z-20">
                        <a
                          href={`https://www.google.com/maps/dir/?api=1&origin=${originCoords.lat},${originCoords.lng}&destination=${selectedDestination.lat},${selectedDestination.lng}&travelmode=walking`}
                          target="_blank"
                          rel="noreferrer"
                          className="px-2.5 py-1 rounded-lg bg-[#0B1120]/85 backdrop-blur-md border border-[#1E293B] text-[10px] font-medium text-[#F8FAFC] hover:text-[#0891DB] flex items-center gap-1 transition-colors"
                        >
                          <ExternalLink className="size-2.5" />
                          View Full Map
                        </a>
                      </div>
                    )}
                  </div>
                </section>

                {/* SECTION 2: Emergency Contacts */}
                <section className="bg-[#111B2E] border border-[#1E293B] rounded-2xl p-5 space-y-3 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="size-8 rounded-lg bg-purple-500/10 text-purple-400 flex items-center justify-center">
                        <Users className="size-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-[#F8FAFC]">Emergency Guardians</h3>
                        <p className="text-[11px] text-[#94A3B8]">Contacts notified upon escalation</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {contacts.length > 0 && (
                        <button
                          type="button"
                          onClick={toggleAllContacts}
                          className="text-[11px] text-[#0891DB] hover:underline cursor-pointer"
                        >
                          {selectedContactIds.length === contacts.length ? "Deselect All" : "Select All"}
                        </button>
                      )}
                      <span className="text-xs font-semibold px-2 py-0.5 rounded bg-[#172338] text-[#94A3B8] border border-[#1E293B]">
                        {selectedContactIds.length} of {contacts.length}
                      </span>
                    </div>
                  </div>

                  {contacts.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#1E293B] p-5 text-center text-xs text-[#94A3B8] space-y-2">
                      <p>No emergency contacts added yet.</p>
                      <Link
                        to="/app/contacts"
                        className="inline-flex items-center gap-1 text-[#0891DB] hover:underline font-semibold"
                      >
                        Add emergency contacts in Circle of Trust →
                      </Link>
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                      {contacts.map((c) => {
                        const isChecked = selectedContactIds.includes(c.id);
                        return (
                          <label
                            key={c.id}
                            className={`flex items-center justify-between p-3 rounded-xl border transition-all cursor-pointer ${
                              isChecked
                                ? "bg-[#172338] border-[#0891DB]/40 text-[#F8FAFC]"
                                : "bg-[#172338]/50 border-[#1E293B] text-[#94A3B8] hover:bg-[#172338]"
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <div className="size-8 rounded-lg bg-[#0891DB]/20 text-[#0891DB] font-bold text-xs flex items-center justify-center">
                                {c.name.charAt(0).toUpperCase()}
                              </div>
                              <div className="text-xs">
                                <p className="font-semibold text-[#F8FAFC]">{c.name}</p>
                                <p className="text-[#94A3B8] text-[11px]">{c.phone} • {c.relation}</p>
                              </div>
                            </div>

                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleContact(c.id)}
                              className="size-4 rounded border-[#1E293B] text-[#0891DB] focus:ring-0 cursor-pointer"
                            />
                          </label>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* SECTION 3: Protection Settings */}
                <section className="bg-[#111B2E] border border-[#1E293B] rounded-2xl p-5 space-y-4 shadow-sm">
                  <div className="flex items-center gap-2">
                    <div className="size-8 rounded-lg bg-[#10B981]/10 text-[#10B981] flex items-center justify-center">
                      <ShieldCheck className="size-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-[#F8FAFC]">Protection Settings</h3>
                      <p className="text-[11px] text-[#94A3B8]">Autonomous escalation policies</p>
                    </div>
                  </div>

                  {/* Live GPS Streaming Toggle */}
                  <div className="flex items-center justify-between p-3 rounded-xl bg-[#172338] border border-[#1E293B]">
                    <div className="pr-3">
                      <p className="text-xs font-semibold text-[#F8FAFC]">Live GPS Telemetry Sharing</p>
                      <p className="text-[11px] text-[#94A3B8] mt-0.5">
                        Stream encrypted real-time position to your guardians throughout journey
                      </p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={shareLiveLocation}
                        onChange={(e) => setShareLiveLocation(e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-[#0B1120] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#0891DB]"></div>
                    </label>
                  </div>

                  {/* Summary bullets */}
                  <div className="space-y-1.5 text-[11px] text-[#94A3B8] pt-1">
                    <div className="flex items-center gap-2">
                      <span className="size-1.5 rounded-full bg-[#10B981]" />
                      <span>Dead Man's Switch: Armed server-side cron monitoring</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="size-1.5 rounded-full bg-[#10B981]" />
                      <span>Automatic SOS trigger upon grace period expiration</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="size-1.5 rounded-full bg-[#10B981]" />
                      <span>Idempotent database locking prevents duplicate alerts</span>
                    </div>
                  </div>
                </section>
              </div>
            </div>

            {/* =========================================================================
                BOTTOM ACTION AREA (Requirements: Prominent but compact, START SAFE JOURNEY, Shield icon)
               ========================================================================= */}
            <div className="bg-[#111B2E] border border-[#1E293B] rounded-2xl p-5 shadow-lg flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="size-10 rounded-xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center shrink-0">
                  <ShieldCheck className="size-6" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-[#F8FAFC]">Ready to Arm Safe Journey</h4>
                  <p className="text-xs text-[#94A3B8]">
                    Your journey is protected by SecureWay. If you fail to check in, help is dispatched.
                  </p>
                </div>
              </div>

              <button
                onClick={handleStart}
                disabled={submitting || !selectedDestination}
                className="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-[#0891DB] hover:bg-[#0780c2] text-[#F8FAFC] font-bold text-sm shadow-md transition-all active:scale-98 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <ShieldCheck className="size-4" />
                <span>{submitting ? "Arming Safe Journey..." : "START SAFE JOURNEY"}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
