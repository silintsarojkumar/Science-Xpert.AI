"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export type UserThemeId = "ocean-cyan" | "navy-3d" | "midnight-slate" | "clinical-light" | "emerald-lab";

export interface ThemeOption {
  id: UserThemeId;
  label: string;
  swatch: string;
  description: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  { id: "ocean-cyan", label: "Ocean Cyan Glass", swatch: "#092b50", description: "Deep cyan-blue radial gradient from ScienceXpert.AI" },
  { id: "navy-3d", label: "Navy Blue 3D", swatch: "#111e35", description: "Default pharmaceutical workstation navy" },
  { id: "midnight-slate", label: "Midnight Slate", swatch: "#141923", description: "Low-glare charcoal slate & steel blue" },
  { id: "emerald-lab", label: "Deep Emerald Lab", swatch: "#0c221f", description: "Botanical research dark green-slate" },
  { id: "clinical-light", label: "Clinical Light", swatch: "#f1f5f9", description: "Daytime paper-crisp laboratory light mode" },
];

interface ThemeContextValue {
  theme: UserThemeId;
  setTheme: (id: UserThemeId) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<UserThemeId>("navy-3d");

  useEffect(() => {
    const saved = typeof window !== "undefined" ? (localStorage.getItem("sx_user_theme") as UserThemeId | null) : null;
    const valid = THEME_OPTIONS.some((t) => t.id === saved) ? (saved as UserThemeId) : "navy-3d";
    setThemeState(valid);
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", valid);
    }
  }, []);

  const setTheme = useCallback((id: UserThemeId) => {
    setThemeState(id);
    if (typeof window !== "undefined") {
      localStorage.setItem("sx_user_theme", id);
    }
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", id);
    }
  }, []);

  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
};

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
