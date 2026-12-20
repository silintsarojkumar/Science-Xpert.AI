"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { apiFetch } from "@/lib/api";

function VerifyEmailInner() {
  const params = useSearchParams();
  const token = params.get("token") || "";
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [msg, setMsg] = useState("Verifying your email...");

  useEffect(() => {
    if (!token) {
      setState("error");
      setMsg("Missing verification token.");
      return;
    }
    apiFetch<{ message: string }>("/auth/verify-email", {
      auth: "none",
      method: "POST",
      body: JSON.stringify({ token }),
    })
      .then((res) => {
        setState("ok");
        setMsg(res.message);
      })
      .catch((err) => {
        setState("error");
        setMsg(err.message || "Verification failed.");
      });
  }, [token]);

  return (
    <div className="w-full max-w-md sx-card-3d p-8 text-center">
      <div className="mb-6 flex justify-center">
        <BrandLogo size="md" showSubtitle />
      </div>
      {state === "loading" && <Loader2 className="mx-auto h-10 w-10 animate-spin text-cyan-400" />}
      {state === "ok" && <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />}
      {state === "error" && <AlertCircle className="mx-auto h-12 w-12 text-rose-400" />}
      <h1 className="mt-4 text-xl font-bold text-white">Email Verification</h1>
      <p className="mt-2 text-sm text-navy-200">{msg}</p>
      <Link href="/login" className="sx-btn-primary mt-6 w-full">
        Proceed to Login
      </Link>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <div className="min-h-screen lab-grid-bg flex items-center justify-center px-4">
      <Suspense fallback={<div className="sx-card p-6 text-sm">Loading...</div>}>
        <VerifyEmailInner />
      </Suspense>
    </div>
  );
}
