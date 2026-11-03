import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import {
  Clock,
  ShieldCheck,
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
} from "@/lib/safe-journey-store";
import { getCurrentLiveLocation, reverseGeocodeCoords } from "@/lib/location-service";
import { searchLocationCoordinates, calculateSafeRoutes, ComputedRoute } from "@/lib/maps-service";

export const Route = createFileRoute("/app/journey")({
  head: () => ({ meta: [{ title: "Safe Journey · SecureWay" }] }),
  component: SafeJourneyPage,
});

const GRACE_OPTIONS = [3, 5, 10, 15];
const DURATION_PRESETS = [15, 30, 45, 60];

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
  } = useSafeJourney();

  // Setup form state
  const [originAddress, setOriginAddress] = useState<string>("Detecting GPS...");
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
        setOriginAddress("Unable to fetch current position");
      }
    } catch {
      setOriginAddress("GPS acquisition error");
    } finally {
      setLoadingOrigin(false);
    }
  };

  const handleSearchDestination = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!destinationInput.trim()) return;

    setSearchingRoute(true);
    try {
      const origin = originCoords || { lat: user?.lat || 12.9716, lng: user?.lng || 77.5946 };
      const resolved = await searchLocationCoordinates(destinationInput);

      if (!resolved) {
        alert("Destination coordinates could not be resolved. Please try a specific address.");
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
        setDurationMinutes(Math.max(10, Math.ceil(calculated[0].durationMins * 1.2)));
      }
    } catch (err: any) {
      alert(err.message || "Failed to calculate route.");
    } finally {
      setSearchingRoute(false);
    }
  };

  const toggleContact = (id: string) => {
    setSelectedContactIds((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  };

  const handleStart = async () => {
    if (!selectedDestination || !originCoords) {
      alert("Please search and select a destination first.");
      return;
    }

    setSubmitting(true);
    try {
      await startSafeJourney({
        userId: user?.id || "guest-user",
        startName: originAddress,
        startLat: originCoords.lat,
        startLng: originCoords.lng,
        destinationName: selectedDestination.name,
        destinationLat: selectedDestination.lat,
        destinationLng: selectedDestination.lng,
        routeGeometry: computedRoute?.routeCoordinates,
        estimatedDurationMinutes: durationMinutes,
        gracePeriodMinutes,
        emergencyContactIds: selectedContactIds,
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

  return (
    <AppShell title="Safe Journey">
      {/* If Active Journey Exists: Display Active Monitor Screen */}
      {activeJourney ? (
        <div className="space-y-5">
          {/* Status Indicator */}
          <div
            className={`rounded-2xl p-4 flex items-center justify-between border ${
              isEmergency
                ? "bg-red-500/10 border-red-500 text-red-500"
                : isGracePeriod
                ? "bg-orange-500/10 border-orange-500 text-orange-500"
                : isAwaitingConfirmation
                ? "bg-yellow-500/10 border-yellow-500 text-yellow-500"
                : "bg-emerald-500/10 border-emerald-500 text-emerald-500"
            }`}
          >
            <div className="flex items-center gap-3">
              <span className="relative flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-current opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-current"></span>
              </span>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider">
                  {isEmergency
                    ? "Emergency Escalation Triggered"
                    : isGracePeriod
                    ? "Grace Period Active"
                    : isAwaitingConfirmation
                    ? "Awaiting Safe Arrival Confirmation"
                    : "Journey Active & Monitored"}
                </p>
                <p className="text-sm opacity-90">Dead Man's Switch armed</p>
              </div>
            </div>
            {isGracePeriod ? <Hourglass className="size-5" /> : <ShieldCheck className="size-5" />}
          </div>

          {/* Hero Countdown Timer Card (Matches Reference Image 2) */}
          <div className="rounded-3xl bg-card border border-border p-6 text-center shadow-card relative overflow-hidden">
            <p className="text-xs uppercase tracking-widest text-muted-foreground font-semibold">
              {isGracePeriod
                ? "Grace Period Remaining"
                : isAwaitingConfirmation
                ? "Arrival Check-in Due"
                : "Time Remaining"}
            </p>

            {/* Large Digital Clock Display */}
            <div
              className={`font-mono text-5xl font-black my-4 tracking-wider tabular-nums ${
                isEmergency
                  ? "text-red-500"
                  : isGracePeriod
                  ? "text-orange-500"
                  : "text-foreground"
              }`}
            >
              {isGracePeriod ? formatTimer(graceRemainingSeconds) : formatTimer(remainingSeconds)}
            </div>

            {/* Progress Bar */}
            <div className="w-full bg-muted rounded-full h-2 overflow-hidden mb-6">
              <div
                className={`h-full transition-all duration-1000 ${
                  isGracePeriod ? "bg-orange-500" : "bg-emerald-500"
                }`}
                style={{ width: `${Math.round(progressRatio * 100)}%` }}
              />
            </div>

            {/* Center Check-in Action Button */}
            <button
              onClick={() => confirmSafeArrival(activeJourney.id)}
              className="inline-flex flex-col items-center gap-2 group cursor-pointer"
            >
              <div className="size-16 rounded-full bg-emerald-500/15 border-2 border-emerald-500 text-emerald-500 grid place-items-center group-hover:scale-105 transition-transform">
                <ShieldCheck className="size-8" />
              </div>
              <span className="font-bold text-emerald-500 text-sm">I'm Safe</span>
            </button>

            <p className="text-xs text-muted-foreground mt-4 max-w-xs mx-auto">
              If you don't check in before the countdown ends, we'll notify your emergency contacts to ensure your safety.
            </p>
          </div>

          {/* Journey Details */}
          <div className="rounded-2xl bg-card border border-border p-5 space-y-3">
            <div className="flex items-start gap-3">
              <div className="size-8 rounded-xl bg-primary/10 text-primary grid place-items-center shrink-0">
                <MapPin className="size-4" />
              </div>
              <div className="flex-1">
                <p className="text-xs font-semibold text-muted-foreground uppercase">Destination</p>
                <p className="text-sm font-semibold">{activeJourney.destinationName}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-2 border-t border-border">
              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase">Expected Arrival</p>
                <p className="text-sm font-bold">
                  {new Date(activeJourney.expectedArrivalAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase">Grace Period</p>
                <p className="text-sm font-bold">{activeJourney.gracePeriodMinutes} mins</p>
              </div>
            </div>

            {activeJourney.shareLiveLocation && (
              <div className="pt-2 border-t border-border flex items-center gap-2 text-xs text-emerald-500 font-semibold">
                <Radio className="size-4 animate-pulse" />
                <span>Live Location Streaming Active</span>
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="space-y-3 pt-2">
            <button
              onClick={() => confirmSafeArrival(activeJourney.id)}
              className="w-full rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-4 text-base shadow-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="size-5" />
              I've Arrived Safely
            </button>

            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => setExtendOpen(true)}
                className="w-full rounded-xl bg-card border border-amber-500/50 hover:border-amber-500 text-amber-500 font-semibold py-3 text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <PlusCircle className="size-4" />
                Extend Journey
              </button>

              <button
                onClick={() => {
                  if (confirm("Are you sure you want to trigger emergency SOS?")) {
                    void triggerJourneyEmergency(activeJourney.id);
                  }
                }}
                className="w-full rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold py-3 text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <AlertTriangle className="size-4" />
                Emergency SOS
              </button>
            </div>

            <button
              onClick={() => {
                if (confirm("Cancel this safe journey session?")) {
                  void cancelSafeJourney(activeJourney.id);
                }
              }}
              className="w-full text-center text-xs text-muted-foreground hover:text-foreground py-2 cursor-pointer"
            >
              Cancel Safe Journey
            </button>
          </div>

          {/* Extend Modal Dialog */}
          {extendOpen && (
            <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm grid place-items-center p-4">
              <div className="w-full max-w-sm rounded-3xl bg-card border border-border p-6 shadow-card space-y-4">
                <h3 className="text-lg font-bold">Extend Journey Time</h3>
                <p className="text-xs text-muted-foreground">
                  Running late or in slow traffic? Add extra minutes to your expected arrival deadline.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {[5, 10, 15, 30].map((mins) => (
                    <button
                      key={mins}
                      onClick={() => {
                        void extendSafeJourney(activeJourney.id, mins);
                        setExtendOpen(false);
                      }}
                      className="py-3 rounded-xl bg-muted hover:bg-primary/20 text-foreground font-bold text-sm cursor-pointer"
                    >
                      +{mins} Mins
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => setExtendOpen(false)}
                  className="w-full py-2.5 rounded-xl border border-border text-sm font-medium cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          )}

          {/* Arrival Confirmation Modal (Matches Reference Image 1) */}
          {(isAwaitingConfirmation || isGracePeriod) && (
            <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex flex-col justify-between p-4 pt-12">
              {/* Push notification style header */}
              <div className="rounded-2xl bg-white text-slate-900 p-3 shadow-lg flex items-center gap-3 max-w-md mx-auto w-full">
                <div className="size-9 rounded-full bg-orange-500 text-white grid place-items-center shrink-0">
                  <ShieldCheck className="size-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between items-center">
                    <p className="text-xs font-bold">Check-in update: Required</p>
                    <p className="text-[10px] text-slate-400">now</p>
                  </div>
                  <p className="text-xs text-slate-600 truncate">
                    Expected arrival reached. Confirm safety before timer expires.
                  </p>
                </div>
              </div>

              {/* Bottom Card */}
              <div className="rounded-3xl bg-white text-slate-900 p-6 shadow-2xl max-w-md mx-auto w-full space-y-4 text-center">
                <h2 className="text-2xl font-black">Is everything OK?</h2>
                <p className="text-xs text-slate-500 leading-relaxed">
                  SecureWay is checking in to verify you reached your destination safely.
                </p>

                <div className="inline-flex items-center gap-2 bg-amber-50 border border-amber-200 px-4 py-1.5 rounded-full text-amber-700 text-xs font-bold">
                  <Hourglass className="size-3.5" />
                  <span>DEAD MAN'S SWITCH: {formatTimer(graceRemainingSeconds)}</span>
                </div>

                <div className="space-y-3 pt-2">
                  <button
                    onClick={() => confirmSafeArrival(activeJourney.id)}
                    className="w-full py-3.5 rounded-2xl bg-green-500 hover:bg-green-600 text-white font-bold text-base flex items-center justify-center gap-2 shadow-md cursor-pointer"
                  >
                    <CheckCircle2 className="size-5" />
                    Yes, I'm OK
                  </button>

                  <button
                    onClick={() => triggerJourneyEmergency(activeJourney.id)}
                    className="w-full py-3.5 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-bold text-base flex items-center justify-center gap-2 shadow-md cursor-pointer"
                  >
                    <AlertTriangle className="size-5" />
                    No, alert friends
                  </button>

                  <button
                    onClick={() => extendSafeJourney(activeJourney.id, 10)}
                    className="w-full py-3 rounded-2xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Eye className="size-4" />
                    Unsure, stay alert (+10 mins)
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* If No Active Journey: Show Setup Interface */
        <div className="space-y-5">
          {/* Concept Banner */}
          <div className="rounded-2xl p-4 bg-primary/10 border border-primary/20 flex items-start gap-3">
            <Clock className="size-5 text-primary shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-primary">
                Dead Man's Switch Safety Protocol
              </p>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                Configure your destination and expected arrival time. If you do not confirm safe arrival within the grace period, SecureWay automatically triggers emergency SOS and alerts your guardians.
              </p>
            </div>
          </div>

          {/* 1. Starting Location */}
          <div className="rounded-2xl bg-card border border-border p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Navigation className="size-3.5 text-primary" />
                Starting Point
              </span>
              <button
                onClick={initOrigin}
                disabled={loadingOrigin}
                className="text-xs text-primary hover:underline flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`size-3 ${loadingOrigin ? "animate-spin" : ""}`} />
                Re-detect
              </button>
            </div>
            <p className="text-sm font-medium">{originAddress}</p>
          </div>

          {/* 2. Destination Input */}
          <div className="rounded-2xl bg-card border border-border p-4 space-y-3">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <MapPin className="size-3.5 text-red-500" />
              Destination
            </span>
            <form onSubmit={handleSearchDestination} className="flex gap-2">
              <input
                type="text"
                placeholder="Search destination or address..."
                value={destinationInput}
                onChange={(e) => setDestinationInput(e.target.value)}
                className="flex-1 rounded-xl bg-background border border-border px-3.5 py-2.5 text-sm"
              />
              <button
                type="submit"
                disabled={searchingRoute}
                className="px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 flex items-center gap-1.5 cursor-pointer"
              >
                <Search className="size-4" />
                {searchingRoute ? "Searching..." : "Find"}
              </button>
            </form>

            {selectedDestination && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 text-xs flex items-center gap-2">
                <CheckCircle2 className="size-4 shrink-0" />
                <span className="font-medium truncate">{selectedDestination.name}</span>
              </div>
            )}
          </div>

          {/* 3. Duration Selector */}
          <div className="rounded-2xl bg-card border border-border p-4 space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Clock className="size-3.5 text-amber-500" />
                Estimated Journey Duration
              </span>
              <span className="text-xs font-bold text-primary">
                ~{new Date(Date.now() + durationMinutes * 60 * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {DURATION_PRESETS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => setDurationMinutes(mins)}
                  className={`py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    durationMinutes === mins
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background border-border text-muted-foreground hover:bg-muted"
                  }`}
                >
                  {mins}m
                </button>
              ))}
            </div>
          </div>

          {/* 4. Grace Period (3, 5, 10, 15 mins) */}
          <div className="rounded-2xl bg-card border border-border p-4 space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Hourglass className="size-3.5 text-pink-500" />
              Dead Man's Switch Grace Period
            </span>
            <p className="text-xs text-muted-foreground">
              Window to respond after arrival deadline before automatic emergency escalation:
            </p>
            <div className="grid grid-cols-4 gap-2 pt-1">
              {GRACE_OPTIONS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => setGracePeriodMinutes(mins)}
                  className={`py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    gracePeriodMinutes === mins
                      ? "bg-pink-600 text-white border-pink-600"
                      : "bg-background border-border text-muted-foreground hover:bg-muted"
                  }`}
                >
                  {mins}m
                </button>
              ))}
            </div>
          </div>

          {/* 5. Contacts Multi-select */}
          <div className="rounded-2xl bg-card border border-border p-4 space-y-3">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Users className="size-3.5 text-purple-500" />
              Guardians to Alert ({selectedContactIds.length})
            </span>
            {contacts.length === 0 ? (
              <p className="text-xs text-muted-foreground">No emergency contacts added yet.</p>
            ) : (
              <div className="space-y-2">
                {contacts.map((c) => {
                  const isChecked = selectedContactIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-muted/50 transition-colors cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleContact(c.id)}
                        className="rounded border-border text-primary size-4"
                      />
                      <div className="flex-1 text-xs">
                        <p className="font-semibold">{c.name}</p>
                        <p className="text-muted-foreground">{c.phone} • {c.relation}</p>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* 6. Live Location Sharing Toggle */}
          <div className="rounded-2xl bg-card border border-border p-4 flex items-center justify-between">
            <div className="pr-4">
              <p className="text-sm font-semibold">Live GPS Streaming</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Stream real-time location to authorized guardians
              </p>
            </div>
            <input
              type="checkbox"
              checked={shareLiveLocation}
              onChange={(e) => setShareLiveLocation(e.target.checked)}
              className="size-5 rounded border-border text-primary cursor-pointer"
            />
          </div>

          {/* Submit */}
          <button
            onClick={handleStart}
            disabled={submitting}
            className="w-full py-4 rounded-2xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-base shadow-lg transition-transform active:scale-98 flex items-center justify-center gap-2 cursor-pointer"
          >
            <ShieldCheck className="size-5" />
            {submitting ? "Starting Safe Journey..." : "Start Safe Journey"}
          </button>
        </div>
      )}
    </AppShell>
  );
}
