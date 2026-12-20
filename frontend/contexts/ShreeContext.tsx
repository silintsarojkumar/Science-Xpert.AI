"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

export interface VoiceConfig {
  voice_enabled: boolean;
  welcome_voice_enabled: boolean;
  wake_word_enabled: boolean;
  spoken_replies_enabled: boolean;
  welcome_template: string;
  speech_rate: number;
  speech_pitch: number;
  preferred_gender: string;
}

const DEFAULT_VOICE: VoiceConfig = {
  voice_enabled: true,
  welcome_voice_enabled: true,
  wake_word_enabled: true,
  spoken_replies_enabled: true,
  welcome_template: "Welcome {name} to the Science Xpert.AI.",
  speech_rate: 0.98,
  speech_pitch: 1.05,
  preferred_gender: "female",
};

interface ShreeContextValue {
  activeFeature: string;
  setActiveFeature: (slug: string) => void;
  contextData: Record<string, any> | null;
  setContextData: (data: Record<string, any> | null) => void;
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  voiceMode: boolean;
  setVoiceMode: (on: boolean) => void;
  voiceConfig: VoiceConfig;
  userVoiceEnabled: boolean;
  setUserVoiceEnabled: (on: boolean) => void;
  effectiveVoiceEnabled: boolean;
  refreshVoiceConfig: () => Promise<void>;
  askShree: (prompt: string) => void;
  pendingPrompt: string | null;
  clearPendingPrompt: () => void;
}

const ShreeContext = createContext<ShreeContextValue | null>(null);

export const ShreeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeFeature, setActiveFeature] = useState("dashboard");
  const [contextData, setContextData] = useState<Record<string, any> | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [voiceMode, setVoiceMode] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [voiceConfig, setVoiceConfig] = useState<VoiceConfig>(DEFAULT_VOICE);
  const [userVoiceEnabled, setUserVoiceEnabledState] = useState(true);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("sx_user_voice_enabled");
      if (saved === "false") setUserVoiceEnabledState(false);
    }
  }, []);

  const setUserVoiceEnabled = useCallback((on: boolean) => {
    setUserVoiceEnabledState(on);
    if (typeof window !== "undefined") {
      localStorage.setItem("sx_user_voice_enabled", on ? "true" : "false");
      if (!on && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    }
  }, []);

  const refreshVoiceConfig = useCallback(async () => {
    try {
      const cfg = await apiFetch<VoiceConfig>("/public/voice-settings", { auth: "none" });
      setVoiceConfig({ ...DEFAULT_VOICE, ...cfg });
    } catch {
      // keep default when offline
    }
  }, []);

  useEffect(() => {
    refreshVoiceConfig();
  }, [refreshVoiceConfig]);

  const effectiveVoiceEnabled = voiceConfig.voice_enabled && userVoiceEnabled;

  const askShree = useCallback((prompt: string) => {
    setPendingPrompt(prompt);
    setIsOpen(true);
  }, []);

  const clearPendingPrompt = useCallback(() => setPendingPrompt(null), []);

  return (
    <ShreeContext.Provider
      value={{
        activeFeature,
        setActiveFeature,
        contextData,
        setContextData,
        isOpen,
        setIsOpen,
        voiceMode,
        setVoiceMode,
        voiceConfig,
        userVoiceEnabled,
        setUserVoiceEnabled,
        effectiveVoiceEnabled,
        refreshVoiceConfig,
        askShree,
        pendingPrompt,
        clearPendingPrompt,
      }}
    >
      {children}
    </ShreeContext.Provider>
  );
};

export function useShree() {
  const ctx = useContext(ShreeContext);
  if (!ctx) throw new Error("useShree must be used inside ShreeProvider");
  return ctx;
}

export function stopSpeaking() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export function speakFemaleVoice(text: string, opts?: { rate?: number; pitch?: number; enabled?: boolean }) {
  if (opts?.enabled === false) return;
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const clean = text.replace(/[*`#]/g, "").slice(0, 600);
    const utt = new SpeechSynthesisUtterance(clean);
    const voices = window.speechSynthesis.getVoices();
    const female =
      voices.find((v) => /female|zira|aria|samantha|victoria|karen|veena|heera|google uk english female/i.test(v.name)) ||
      voices.find((v) => /en-IN|en-US|en-GB/i.test(v.lang)) ||
      voices[0];
    if (female) utt.voice = female;
    utt.rate = opts?.rate ?? 0.98;
    utt.pitch = opts?.pitch ?? 1.05;
    window.speechSynthesis.speak(utt);
  } catch {
    // browser autoplay restriction handled gracefully
  }
}
