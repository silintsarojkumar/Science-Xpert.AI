"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Bell, ChevronDown, ChevronUp, Volume2, VolumeX } from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { FeatureIcon } from "@/components/FeatureIcon";
import { useAuth } from "@/contexts/AuthContext";
import { speakFemaleVoice, useShree } from "@/contexts/ShreeContext";
import { apiFetch } from "@/lib/api";

function getGreeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

export default function DashboardPage() {
  const { user, features, welcomeSpokenRef } = useAuth();
  const { askShree, voiceConfig, userVoiceEnabled, setUserVoiceEnabled, effectiveVoiceEnabled } = useShree();
  const [summary, setSummary] = useState<any>(null);
  const [developers, setDevelopers] = useState<any[]>([]);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [greeting, setGreeting] = useState("Welcome back");

  useEffect(() => {
    setGreeting(getGreeting());
    apiFetch("/public/dashboard-summary", { auth: "none" }).then(setSummary).catch(() => {});
    apiFetch("/public/developers", { auth: "none" }).then(setDevelopers).catch(() => {});
  }, []);

  useEffect(() => {
    if (user && !welcomeSpokenRef.current && effectiveVoiceEnabled && voiceConfig.welcome_voice_enabled) {
      welcomeSpokenRef.current = true;
      const firstName = user.full_name.split(" ")[0] || user.full_name;
      const line = (voiceConfig.welcome_template || "Welcome {name} to the Science Xpert.AI.").replace("{name}", firstName);
      speakFemaleVoice(line, { rate: voiceConfig.speech_rate, pitch: voiceConfig.speech_pitch });
    }
  }, [user, welcomeSpokenRef, voiceConfig, effectiveVoiceEnabled]);

  const firstName = user?.full_name?.split(" ")[0] || "Researcher";

  return (
    <DashboardShell featureSlug="dashboard">
      <div className="space-y-8">
        {/* Warm, human header — zero robotic jargon */}
        <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              {greeting}, {firstName}
            </h1>
            <p className="mt-1 text-sm text-navy-300">
              Pick up where you left off, or jump into any calculation or writing tool below.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {voiceConfig.voice_enabled && (
              <button
                onClick={() => setUserVoiceEnabled(!userVoiceEnabled)}
                className="sx-btn-navy text-xs py-1.5"
              >
                {userVoiceEnabled ? <Volume2 className="h-3.5 w-3.5 text-blue-300" /> : <VolumeX className="h-3.5 w-3.5 text-navy-400" />}
                {userVoiceEnabled ? "Voice on" : "Voice muted"}
              </button>
            )}
            <button
              onClick={() => askShree("Give me a quick, friendly overview of the tools available in Science Xpert.AI.")}
              className="sx-btn-primary text-xs py-1.5"
            >
              Ask Shree
            </button>
          </div>
        </section>

        {/* Single calm horizontal metrics band (Stripe/Linear style — not 4 heavy boxed tiles) */}
        <section className="grid grid-cols-2 divide-y divide-navy-700/45 border-y border-navy-600/30 py-4 sm:grid-cols-4 sm:divide-y-0 sm:divide-x">
          <div className="py-2 sm:py-0 sm:pr-6">
            <div className="text-xs text-navy-300">Researchers registered</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-white">
              {summary?.total_registered_users ?? "—"}
            </div>
          </div>
          <div className="py-2 sm:py-0 sm:px-6">
            <div className="text-xs text-navy-300">Total sign-ins</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-white">
              {summary?.total_user_visits ?? "—"}
            </div>
          </div>
          <div className="py-2 sm:py-0 sm:px-6">
            <div className="text-xs text-navy-300">Polymers / Solvents</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-white">
              {summary?.polymer_count ?? "—"} <span className="text-sm font-normal text-navy-400">/</span> {summary?.solvent_count ?? "—"}
            </div>
          </div>
          <div className="py-2 sm:py-0 sm:pl-6">
            <div className="text-xs text-navy-300">Access status</div>
            <div className="mt-1.5 text-sm font-semibold text-white">
              {summary?.subscription_enabled ? "Subscription plan" : "Open access"}
            </div>
            <div className="text-[11px] text-navy-400">
              {summary?.subscription_enabled ? "Plan required for lab tools" : "All tools currently free"}
            </div>
          </div>
        </section>

        {/* Quiet announcement strip (only when admin posts one) */}
        {summary?.messages?.length > 0 && (
          <section className="space-y-2">
            {summary.messages.map((m: any) => (
              <div key={m.id} className="flex items-start gap-3 rounded-lg border border-navy-600/35 bg-navy-900/60 px-4 py-3 text-xs">
                <Bell className="mt-0.5 h-4 w-4 shrink-0 text-blue-300" />
                <div>
                  <span className="font-semibold text-white">{m.title}</span>
                  <span className="mx-2 text-navy-500">·</span>
                  <span className="text-navy-200">{m.content}</span>
                </div>
              </div>
            ))}
          </section>
        )}

        {/* Quick-jump cards for top 2 flagship tools */}
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Link href="/features/dilutionxpert" className="sx-card-hover p-5 flex items-start justify-between gap-4 group">
            <div>
              <div className="text-sm font-semibold text-white">DilutionXpert</div>
              <p className="mt-1 text-xs leading-relaxed text-navy-300">
                Stock prep (C₁V₁=C₂V₂), UV calibration regression, Accuracy, Precision, LOD/LOQ, Robustness &amp; PDF/Excel exports.
              </p>
            </div>
            <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-navy-400 transition-transform group-hover:translate-x-0.5 group-hover:text-blue-300" />
          </Link>
          <Link href="/features/drugxpert" className="sx-card-hover p-5 flex items-start justify-between gap-4 group">
            <div>
              <div className="text-sm font-semibold text-white">DrugXpert</div>
              <p className="mt-1 text-xs leading-relaxed text-navy-300">
                Screen solvents against polymers using Hansen Solubility Parameters (Ra &amp; RED) backed by literature records.
              </p>
            </div>
            <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-navy-400 transition-transform group-hover:translate-x-0.5 group-hover:text-blue-300" />
          </Link>
        </section>

        {/* Clean calm list of all 15 modules (expandable briefings) */}
        <section>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-white">All 15 workspaces</h2>
            <span className="text-xs text-navy-400">Click a row for details &amp; input requirements</span>
          </div>

          <div className="border-t border-navy-600/30 divide-y divide-navy-700/40">
            {features.map((f) => {
              const expanded = expandedId === f.id;
              return (
                <div key={f.id} className="transition-colors hover:bg-navy-900/50">
                  <div className="flex items-center gap-3 py-3 px-2">
                    <span className="w-5 shrink-0 font-mono text-[11px] tabular-nums text-navy-400">
                      {f.display_order}
                    </span>
                    <FeatureIcon name={f.icon} className="h-4 w-4 shrink-0 text-blue-300/90" />
                    <button
                      onClick={() => setExpandedId(expanded ? null : f.id)}
                      className="flex flex-1 items-center justify-between gap-3 text-left min-w-0"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] font-medium text-white truncate">{f.name}</span>
                          {!f.is_enabled && (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">Off</span>
                          )}
                        </div>
                        <div className="text-xs text-navy-300 truncate">{f.briefing.what_it_does}</div>
                      </div>
                      {expanded ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-navy-400" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-navy-400" />
                      )}
                    </button>
                    <Link href={f.route} className="text-xs font-medium text-blue-300 hover:text-blue-200 px-2 py-1 shrink-0">
                      Open →
                    </Link>
                  </div>

                  {expanded && (
                    <div className="grid grid-cols-1 gap-4 px-2 pb-4 pt-1 pl-12 text-xs md:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <div className="font-medium text-navy-200">Purpose</div>
                        <p className="mt-1 text-navy-300 leading-relaxed">{f.briefing.scientific_purpose}</p>
                      </div>
                      <div>
                        <div className="font-medium text-navy-200">Inputs</div>
                        <p className="mt-1 text-navy-300 leading-relaxed">{f.briefing.input_requirements}</p>
                      </div>
                      <div>
                        <div className="font-medium text-navy-200">Output</div>
                        <p className="mt-1 text-navy-300 leading-relaxed">{f.briefing.output_description}</p>
                      </div>
                      <div>
                        <div className="font-medium text-navy-200">Typical use</div>
                        <p className="mt-1 text-navy-300 leading-relaxed">{f.briefing.research_use_case}</p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {developers.length > 0 && (
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-navy-600/25 pt-5 text-xs text-navy-400">
            <span>
              Built by <strong className="text-navy-200">{developers[0].name}</strong> · {developers[0].software_developed}
            </span>
            <div className="flex gap-4">
              <Link href="/features/about-developers" className="hover:text-white">About developers</Link>
              <Link href="/help-desk" className="hover:text-white">Help desk</Link>
              <Link href="/reviews" className="hover:text-white">Leave feedback</Link>
            </div>
          </footer>
        )}
      </div>
    </DashboardShell>
  );
}
