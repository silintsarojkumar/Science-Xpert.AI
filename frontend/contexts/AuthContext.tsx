"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiFetch, clearToken, getToken, setToken } from "@/lib/api";
import type { AdminInfo, FeatureItem, UserInfo } from "@/types";

interface AuthContextValue {
  user: UserInfo | null;
  admin: AdminInfo | null;
  features: FeatureItem[];
  loading: boolean;
  refreshUser: () => Promise<void>;
  refreshFeatures: () => Promise<void>;
  loginUser: (email: string, password: string) => Promise<UserInfo>;
  loginAdmin: (email: string, password: string) => Promise<AdminInfo>;
  setAdminInfo: (info: AdminInfo) => void;
  logoutUser: () => Promise<void>;
  logoutAdmin: () => Promise<void>;
  welcomeSpokenRef: React.MutableRefObject<boolean>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [admin, setAdmin] = useState<AdminInfo | null>(null);
  const [features, setFeatures] = useState<FeatureItem[]>([]);
  const [loading, setLoading] = useState(true);
  const welcomeSpokenRef = React.useRef(false);

  const refreshFeatures = useCallback(async () => {
    try {
      const data = await apiFetch<FeatureItem[]>("/public/features", { auth: "none" });
      setFeatures(data);
    } catch {
      // backend might be starting up
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const tok = getToken("user");
    if (!tok) {
      setUser(null);
      return;
    }
    try {
      const me = await apiFetch<UserInfo>("/auth/me", { auth: "user" });
      setUser(me);
    } catch {
      clearToken("user");
      setUser(null);
    }
  }, []);

  useEffect(() => {
    (async () => {
      await Promise.all([refreshFeatures(), refreshUser()]);
      const adminTok = getToken("admin");
      if (adminTok) {
        const saved = typeof window !== "undefined" ? localStorage.getItem("sx_admin_info") : null;
        if (saved) {
          try {
            setAdmin(JSON.parse(saved));
          } catch {
            clearToken("admin");
          }
        }
      }
      setLoading(false);
    })();
  }, [refreshFeatures, refreshUser]);

  const loginUser = useCallback(async (email: string, password: string) => {
    const res = await apiFetch<{ access_token: string; refresh_token: string; user: UserInfo }>(
      "/auth/login",
      {
        auth: "none",
        method: "POST",
        body: JSON.stringify({ email, password }),
      }
    );
    setToken(res.access_token, "user");
    if (typeof window !== "undefined") {
      localStorage.setItem("sx_user_refresh", res.refresh_token);
    }
    welcomeSpokenRef.current = false;
    setUser(res.user);
    return res.user;
  }, []);

  const loginAdmin = useCallback(async (email: string, password: string) => {
    const res = await apiFetch<{ access_token: string; admin: AdminInfo }>("/auth/admin/login", {
      auth: "none",
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setToken(res.access_token, "admin");
    if (typeof window !== "undefined") {
      localStorage.setItem("sx_admin_info", JSON.stringify(res.admin));
    }
    setAdmin(res.admin);
    return res.admin;
  }, []);

  const setAdminInfo = useCallback((info: AdminInfo) => {
    setAdmin(info);
    if (typeof window !== "undefined") {
      localStorage.setItem("sx_admin_info", JSON.stringify(info));
    }
  }, []);

  const logoutUser = useCallback(async () => {
    try {
      await apiFetch("/auth/logout", { auth: "user", method: "POST" });
    } catch {
      // ignore network error on logout
    }
    clearToken("user");
    if (typeof window !== "undefined") localStorage.removeItem("sx_user_refresh");
    welcomeSpokenRef.current = false;
    setUser(null);
  }, []);

  const logoutAdmin = useCallback(async () => {
    try {
      await apiFetch("/auth/logout", { auth: "admin", method: "POST" });
    } catch {
      // ignore
    }
    clearToken("admin");
    if (typeof window !== "undefined") localStorage.removeItem("sx_admin_info");
    setAdmin(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        admin,
        features,
        loading,
        refreshUser,
        refreshFeatures,
        loginUser,
        loginAdmin,
        setAdminInfo,
        logoutUser,
        logoutAdmin,
        welcomeSpokenRef,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
