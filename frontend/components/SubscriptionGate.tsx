"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Ban, Clock, CreditCard, Lock } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { apiFetch } from "@/lib/api";

export const SubscriptionGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const pathname = usePathname();
  const { features } = useAuth();
  const [checking, setChecking] = useState(true);
  const [state, setState] = useState<{
    has_access: boolean;
    reason: "ok" | "disabled" | "subscription" | "daily_limit";
    message: string;
    daily_limit: number | null;
    used_today: number;
    remaining_today: number | null;
    name: string;
  }>({
    has_access: true,
    reason: "ok",
    message: "",
    daily_limit: null,
    used_today: 0,
    remaining_today: null,
    name: "",
  });

  useEffect(() => {
    const matched = features.find(
      (f) => pathname === f.route || (f.route !== "/" && pathname?.startsWith(`${f.route}/`))
    );
    const req = matched
      ? apiFetch<any>(`/modules/access-status/${matched.slug}`, { auth: "user" })
      : apiFetch<any>("/subscriptions/status", { auth: "user" }).then((r) => ({
          ...r,
          reason: r.has_access ? "ok" : "subscription",
          daily_limit: null,
          used_today: 0,
          remaining_today: null,
          name: "",
        }));

    setChecking(true);
    req
      .then((res) => {
        setState({
          has_access: Boolean(res.has_access),
          reason: res.reason || (res.has_access ? "ok" : "subscription"),
          message: res.message || "",
          daily_limit: res.daily_limit ?? null,
          used_today: Number(res.used_today || 0),
          remaining_today: res.remaining_today ?? null,
          name: res.name || "",
        });
      })
      .catch(() =>
        setState((prev) => ({ ...prev, has_access: true, reason: "ok" }))
      )
      .finally(() => setChecking(false));
  }, [pathname, features]);

  if (checking) {
    return <div className="sx-card p-8 text-center text-sm text-navy-200">Checking access permissions...</div>;
  }

  if (!state.has_access) {
    const isDisabled = state.reason === "disabled";
    const isLimit = state.reason === "daily_limit";
    return (
      <div className="sx-card-3d mx-auto max-w-xl p-10 text-center">
        <div
          className={`mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border ${
            isDisabled
              ? "border-slate-400/40 bg-slate-500/15 text-slate-200"
              : isLimit
              ? "border-rose-400/40 bg-rose-500/15 text-rose-300"
              : "border-amber-400/40 bg-amber-500/15 text-amber-300"
          }`}
        >
          {isDisabled ? (
            <Ban className="h-7 w-7" />
          ) : isLimit ? (
            <Clock className="h-7 w-7" />
          ) : (
            <Lock className="h-7 w-7" />
          )}
        </div>
        <h2 className="text-2xl font-bold text-white">
          {isDisabled
            ? "Service Temporarily Disabled"
            : isLimit
            ? "Daily Usage Limit Reached"
            : "Subscription Required"}
        </h2>
        <p className="mt-2 text-sm text-navy-200">
          {state.message ||
            (isDisabled
              ? "This service has been turned off by the administrator."
              : isLimit
              ? "You have used your allowed daily quota for this service."
              : "Your subscription has ended. Please subscribe again.")}
        </p>
        <div className="mt-6 flex justify-center gap-3">
          {!isDisabled && !isLimit && (
            <Link href="/subscription" className="sx-btn-primary">
              <CreditCard className="h-4 w-4" />
              View Subscription Plans
            </Link>
          )}
          <Link href="/dashboard" className="sx-btn-navy">
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      {state.daily_limit !== null && state.daily_limit > 0 && (
        <div className="mb-3 flex justify-end">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/35 bg-cyan-500/10 px-3 py-1 text-[11px] font-medium text-cyan-200">
            <Clock className="h-3 w-3" />
            Daily usage: <strong>{state.used_today}</strong> / {state.daily_limit} used ({state.remaining_today} left today)
          </span>
        </div>
      )}
      {children}
    </>
  );
};
