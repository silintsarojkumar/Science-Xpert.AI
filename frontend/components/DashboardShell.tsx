"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  CreditCard,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Palette,
  Settings,
  User as UserIcon,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { BrandLogo } from "./BrandLogo";
import { FeatureIcon } from "./FeatureIcon";
import { useAuth } from "@/contexts/AuthContext";
import { useShree } from "@/contexts/ShreeContext";
import { THEME_OPTIONS, useTheme, type UserThemeId } from "@/contexts/ThemeContext";
import { ShreeWidget } from "./ShreeWidget";

function getInitials(name?: string | null) {
  if (!name) return "R";
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

export const DashboardShell: React.FC<{
  children: React.ReactNode;
  featureSlug?: string;
  requireAuth?: boolean;
}> = ({ children, featureSlug, requireAuth = true }) => {
  const { user, features, loading, logoutUser } = useAuth();
  const { setActiveFeature, voiceConfig, userVoiceEnabled, setUserVoiceEnabled, effectiveVoiceEnabled } = useShree();
  const { theme, setTheme } = useTheme();
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    setActiveFeature(featureSlug || "dashboard");
  }, [featureSlug, setActiveFeature]);

  useEffect(() => {
    if (requireAuth && !loading && !user) {
      router.replace("/login");
    }
  }, [requireAuth, loading, user, router]);

  if (requireAuth && (loading || !user)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-navy-950">
        <div className="flex items-center gap-3 text-sm text-navy-200">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-blue-400 border-t-transparent" />
          Opening your workspace...
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-navy-950 text-navy-50">
      {/* Calm, understated left sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-navy-600/30 bg-navy-900 transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-navy-600/25 px-4">
          <Link href="/dashboard">
            <BrandLogo size="sm" />
          </Link>
          <button
            onClick={() => setSidebarOpen(false)}
            className="rounded-md p-1 text-navy-300 hover:bg-navy-800 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-0.5">
          <Link
            href="/dashboard"
            onClick={() => setSidebarOpen(false)}
            className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors ${
              pathname === "/dashboard"
                ? "bg-navy-800 text-white shadow-3d-sm"
                : "text-navy-200 hover:bg-navy-800/60 hover:text-white"
            }`}
          >
            <LayoutDashboard className="h-4 w-4 shrink-0 text-blue-400" />
            <span>Home</span>
          </Link>

          <div className="px-2.5 pt-4 pb-1.5 text-[11px] font-medium text-navy-400">
            Tools &amp; workspaces
          </div>

          {features
            .filter((f) => f.is_enabled)
            .map((f) => {
              const active = pathname === f.route || pathname?.startsWith(`${f.route}/`);
              return (
                <Link
                  key={f.id}
                  href={f.route}
                  onClick={() => setSidebarOpen(false)}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] transition-colors ${
                    active
                      ? "bg-navy-800 font-medium text-white shadow-3d-sm"
                      : "text-navy-100/80 hover:bg-navy-800/55 hover:text-white"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-4 shrink-0 font-mono text-[10px] tabular-nums text-navy-400">
                      {f.display_order}
                    </span>
                    <FeatureIcon
                      name={f.icon}
                      className={`h-3.5 w-3.5 shrink-0 ${active ? "text-blue-300" : "text-navy-300/80"}`}
                    />
                    <span className="truncate">{f.name}</span>
                  </div>
                  {!f.is_protected ? (
                    <span className="shrink-0 rounded bg-emerald-500/15 border border-emerald-400/30 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-300">
                      Free
                    </span>
                  ) : user?.subscription?.status !== "active" ? (
                    <Lock className="h-3 w-3 shrink-0 text-navy-400/80" />
                  ) : null}
                </Link>
              );
            })}
        </nav>

        {/* Bottom account section */}
        <div className="border-t border-navy-600/25 p-2.5 space-y-0.5">
          <Link
            href="/subscription"
            className={`flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
              pathname === "/subscription" ? "bg-navy-800 text-white" : "text-navy-200 hover:bg-navy-800/60 hover:text-white"
            }`}
          >
            <CreditCard className="h-3.5 w-3.5 text-navy-400" />
            Plans &amp; billing
          </Link>
          <Link
            href="/settings"
            className={`flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
              pathname === "/settings" ? "bg-navy-800 text-white" : "text-navy-200 hover:bg-navy-800/60 hover:text-white"
            }`}
          >
            <Settings className="h-3.5 w-3.5 text-navy-400" />
            Preferences
          </Link>
          {user && (
            <div className="mt-2 flex items-center gap-2 rounded-lg px-2 py-2 border-t border-navy-700/40">
              <Link href="/profile" className="flex flex-1 items-center gap-2.5 min-w-0">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600/25 text-[11px] font-semibold text-blue-200 border border-blue-400/25">
                  {getInitials(user.full_name)}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-white">{user.full_name}</div>
                  <div className="truncate text-[10.5px] text-navy-400">{user.institution || user.email}</div>
                </div>
              </Link>
              <button
                onClick={async () => {
                  await logoutUser();
                  router.push("/login");
                }}
                title="Sign out"
                className="rounded-md p-1.5 text-navy-400 hover:bg-rose-950/50 hover:text-rose-300"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {!user && (
            <Link href="/profile" className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs text-navy-200 hover:bg-navy-800/60">
              <UserIcon className="h-3.5 w-3.5 text-navy-400" />
              Profile
            </Link>
          )}
        </div>
      </aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-30 bg-black/55 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-navy-600/25 bg-navy-900/90 px-4 backdrop-blur-md lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="rounded-md border border-navy-600/45 p-1.5 text-navy-200 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="text-xs text-navy-300 truncate">
              {user?.institution ? (
                <span className="font-medium text-navy-200">{user.institution}</span>
              ) : (
                <span className="font-medium text-navy-200">Science Xpert.AI</span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* User-end AI Voice ON/OFF quick switch */}
            <button
              onClick={() => setUserVoiceEnabled(!userVoiceEnabled)}
              disabled={!voiceConfig.voice_enabled}
              title={
                !voiceConfig.voice_enabled
                  ? "Voice disabled by administrator"
                  : effectiveVoiceEnabled
                  ? "Turn AI voice off"
                  : "Turn AI voice on"
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                effectiveVoiceEnabled
                  ? "border-navy-600/45 bg-navy-850 text-navy-100 hover:border-blue-400/40"
                  : "border-navy-700/60 bg-navy-950/60 text-navy-400 hover:text-navy-200"
              }`}
            >
              {effectiveVoiceEnabled ? (
                <>
                  <Volume2 className="h-3.5 w-3.5 text-blue-300" />
                  <span className="hidden sm:inline">Voice on</span>
                </>
              ) : (
                <>
                  <VolumeX className="h-3.5 w-3.5 text-navy-400" />
                  <span className="hidden sm:inline">
                    {voiceConfig.voice_enabled ? "Voice off" : "Voice disabled"}
                  </span>
                </>
              )}
            </button>

            {/* User-end Theme Switcher */}
            <label
              className="inline-flex items-center gap-1.5 rounded-lg border border-navy-600/45 bg-navy-850 px-2 py-1 text-[11px] text-navy-200"
              title="Switch theme"
            >
              <Palette className="h-3.5 w-3.5 text-navy-300" />
              <select
                value={theme}
                onChange={(e) => setTheme(e.target.value as UserThemeId)}
                className="bg-transparent text-[11px] font-medium outline-none cursor-pointer"
                aria-label="Theme selector"
              >
                {THEME_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id} className="bg-navy-900 text-white">
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            {user?.subscription?.status === "active" ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {user.subscription.plan_name || "Active"}
              </span>
            ) : user?.subscription?.status === "expired" ? (
              <Link href="/subscription" className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                Renew plan
              </Link>
            ) : null}
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 lg:px-8 lg:py-8">{children}</main>
      </div>

      <ShreeWidget />
    </div>
  );
};
