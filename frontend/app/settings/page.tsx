"use client";

import React, { useEffect, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { speakFemaleVoice, stopSpeaking, useShree } from "@/contexts/ShreeContext";
import { THEME_OPTIONS, useTheme } from "@/contexts/ThemeContext";
import { apiFetch } from "@/lib/api";

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const { voiceConfig, userVoiceEnabled, setUserVoiceEnabled, effectiveVoiceEnabled } = useShree();
  const [shreeStatus, setShreeStatus] = useState<any>(null);

  useEffect(() => {
    apiFetch("/shree/status", { auth: "none" }).then(setShreeStatus).catch(() => {});
  }, []);

  return (
    <DashboardShell featureSlug="settings">
      <div className="space-y-8 max-w-3xl">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Preferences</h1>
          <p className="mt-1 text-sm text-navy-300">
            Choose how Science Xpert.AI looks and sounds on this device.
          </p>
        </div>

        {/* Appearance row */}
        <section className="grid grid-cols-1 gap-4 border-t border-navy-600/30 pt-6 md:grid-cols-3">
          <div>
            <h2 className="text-sm font-medium text-white">Appearance</h2>
            <p className="mt-1 text-xs text-navy-300">Saved locally in your browser.</p>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:col-span-2">
            {THEME_OPTIONS.map((opt) => {
              const active = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  onClick={() => setTheme(opt.id)}
                  className={`flex items-center gap-3 rounded-lg border p-3 text-left transition ${
                    active
                      ? "border-blue-400 bg-navy-800/80 shadow-3d-sm"
                      : "border-navy-600/35 bg-navy-900/40 hover:border-navy-400/60"
                  }`}
                >
                  <span
                    className="h-7 w-7 shrink-0 rounded-md border border-navy-400/40"
                    style={{ backgroundColor: opt.swatch }}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-white">
                      {opt.label}
                      {active && <span className="ml-1.5 text-[10px] text-blue-300">Selected</span>}
                    </div>
                    <div className="text-[11px] text-navy-300 truncate">{opt.description}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Personal AI Voice control row */}
        <section className="grid grid-cols-1 gap-4 border-t border-navy-600/30 pt-6 md:grid-cols-3">
          <div>
            <h2 className="text-sm font-medium text-white">AI voice</h2>
            <p className="mt-1 text-xs text-navy-300">
              Turn Shree&apos;s spoken greeting, replies, and mic input on or off just for you.
            </p>
          </div>
          <div className="space-y-3 md:col-span-2">
            <div className="flex items-center justify-between gap-4 rounded-lg border border-navy-600/35 bg-navy-900/40 p-4">
              <div className="flex items-center gap-3">
                {effectiveVoiceEnabled ? (
                  <Volume2 className="h-5 w-5 text-blue-300" />
                ) : (
                  <VolumeX className="h-5 w-5 text-navy-400" />
                )}
                <div>
                  <div className="text-sm font-medium text-white">
                    {!voiceConfig.voice_enabled
                      ? "Disabled by administrator"
                      : userVoiceEnabled
                      ? "AI voice is on"
                      : "AI voice is muted"}
                  </div>
                  <div className="text-xs text-navy-300">
                    {!voiceConfig.voice_enabled
                      ? "Platform voice features are currently paused site-wide."
                      : userVoiceEnabled
                      ? "Shree can greet you and read answers aloud."
                      : "All spoken audio and mic input stay silent."}
                  </div>
                </div>
              </div>
              <button
                disabled={!voiceConfig.voice_enabled}
                onClick={() => {
                  const next = !userVoiceEnabled;
                  setUserVoiceEnabled(next);
                  if (!next) stopSpeaking();
                }}
                className={userVoiceEnabled && voiceConfig.voice_enabled ? "sx-btn-navy text-xs py-1.5" : "sx-btn-primary text-xs py-1.5"}
              >
                {userVoiceEnabled ? "Mute voice" : "Turn on"}
              </button>
            </div>

            {effectiveVoiceEnabled && (
              <button
                onClick={() =>
                  speakFemaleVoice("Hi, Shree voice output is working normally.", {
                    rate: voiceConfig.speech_rate,
                    pitch: voiceConfig.speech_pitch,
                  })
                }
                className="text-xs font-medium text-blue-300 hover:underline"
              >
                Play a short voice test →
              </button>
            )}
          </div>
        </section>

        {/* AI assistant status row */}
        <section className="grid grid-cols-1 gap-4 border-t border-navy-600/30 pt-6 md:grid-cols-3">
          <div>
            <h2 className="text-sm font-medium text-white">Shree AI engine</h2>
            <p className="mt-1 text-xs text-navy-300">Current backend provider configured by admin.</p>
          </div>
          <div className="md:col-span-2 divide-y divide-navy-700/40 text-xs">
            <div className="flex justify-between py-2">
              <span className="text-navy-300">Provider</span>
              <span className="font-mono text-white">{shreeStatus?.ai_provider || "—"}</span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-navy-300">Model</span>
              <span className="font-mono text-white">{shreeStatus?.ai_model || "Local tools"}</span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-navy-300">Status</span>
              <span className={shreeStatus?.llm_connected ? "text-emerald-300" : "text-amber-300"}>
                {shreeStatus?.llm_connected ? "Connected" : "Running local scientific tools"}
              </span>
            </div>
          </div>
        </section>
      </div>
    </DashboardShell>
  );
}
