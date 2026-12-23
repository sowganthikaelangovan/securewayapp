import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { Home, Users, MapPin, Route as RouteIcon, User as UserIcon, LogOut, Siren } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { useSecureway } from "@/lib/secureway-store";
import { logoutUnlessJourneyActive } from "@/lib/safe-journey-store";
import { startCircle, useCircle } from "@/lib/circle-store";
import { auth as firebaseAuth } from "@/integrations/firebase/client";

const tabs = [
  { to: "/app", label: "Home", icon: Home, exact: true },
  { to: "/app/contacts", label: "Contacts", icon: Users },
  { to: "/app/location", label: "Location", icon: MapPin },
  { to: "/app/routes", label: "Routes", icon: RouteIcon },
  { to: "/app/profile", label: "Profile", icon: UserIcon },
];

export function AppShell({
  children,
  title,
  maxWidth = "max-w-md",
  headerRight,
}: {
  children: ReactNode;
  title?: string;
  maxWidth?: string;
  headerRight?: ReactNode;
}) {
  const navigate = useNavigate();
  const location = useLocation();

  const { user } = useSecureway();
  const othersInDanger = useCircle().circle?.alerts.filter((a) => !a.mine) ?? [];

  useEffect(startCircle, []);

  useEffect(() => {
    // If user is already authenticated in SecureWay, allow full access
    if (user) return;

    // Check if session exists before redirecting
    const timer = setTimeout(() => {
      if (!user && !firebaseAuth.currentUser) {
        navigate({ to: "/app/login" });
      }
    }, 600);

    return () => clearTimeout(timer);
  }, [navigate, user]);

  return (
    <div className="min-h-screen bg-background pb-24">
      <header className="sticky top-0 z-30 backdrop-blur-xl bg-background/80 border-b border-border">
        <div className={`${maxWidth} mx-auto px-4 sm:px-6 py-4 flex items-center justify-between`}>
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">SecureWay</p>
            <h1 className="text-xl font-semibold">{title ?? "Home"}</h1>
          </div>
          <div className="flex items-center gap-2">
            {headerRight}
            <button
              onClick={() =>
                logoutUnlessJourneyActive().then(
                  () => navigate({ to: "/app/login" }),
                  (err: Error) => alert(err.message),
                )
              }
              className="p-2 rounded-full hover:bg-muted text-muted-foreground transition-colors cursor-pointer"
              aria-label="Sign out"
            >
              <LogOut className="size-5" />
            </button>
          </div>
        </div>
      </header>

      {othersInDanger.length > 0 && location.pathname !== "/app/circle" && (
        <Link
          to="/app/circle"
          role="alert"
          className="block bg-emergency text-emergency-foreground px-4 py-3 text-center text-sm font-semibold"
        >
          <Siren className="inline size-4 mr-2 animate-pulse" />
          {othersInDanger.map((a) => a.name).join(", ")} {othersInDanger.length === 1 ? "needs" : "need"} help. Tap to
          see where.
        </Link>
      )}

      <main className={`${maxWidth} mx-auto px-4 sm:px-6 pt-6`}>{children}</main>

      <nav className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[min(420px,calc(100%-2rem))]">
        <div className="bg-card/95 backdrop-blur-xl border border-border shadow-card rounded-full px-3 py-2 flex items-center justify-between">
          {tabs.map((t) => {
            const active = t.exact
              ? location.pathname === t.to
              : location.pathname.startsWith(t.to);
            const Icon = t.icon;
            return (
              <Link
                key={t.to}
                to={t.to}
                className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded-full transition-colors ${
                  active ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                <Icon className="size-5" />
                <span className="text-[10px] font-medium">{t.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
