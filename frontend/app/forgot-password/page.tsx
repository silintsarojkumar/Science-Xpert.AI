"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Mail, Loader2, CheckCircle2 } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { apiFetch } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ message: string; devUrl?: string } | null>(null);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await apiFetch<any>("/auth/forgot-password", {
        auth: "none",
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setResult({ message: res.message, devUrl: res.dev_reset_url });
    } catch (err: any) {
      setError(err.message || "Request failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen lab-grid-bg flex items-center justify-center px-4">
      <div className="w-full max-w-md sx-card-3d p-8">
        <div className="mb-6 flex justify-center">
          <Link href="/">
            <BrandLogo size="md" showSubtitle />
          </Link>
        </div>
        <h1 className="text-center text-2xl font-bold text-white">Forgot Password</h1>
        <p className="mt-1 text-center text-xs text-navy-200/80">
          Enter your registered email to receive a single-use password reset link
        </p>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-sm text-rose-200">
            {error}
          </div>
        )}

        {result ? (
          <div className="mt-6 rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-4 text-sm text-emerald-100">
            <div className="flex items-center gap-2 font-semibold text-emerald-300">
              <CheckCircle2 className="h-5 w-5" /> Reset Request Processed
            </div>
            <p className="mt-2">{result.message}</p>
            {result.devUrl && (
              <div className="mt-3 rounded-lg bg-navy-950/80 p-3 text-xs">
                <div className="font-semibold text-cyan-300">Dev Reset Link (SMTP unconfigured):</div>
                <a href={result.devUrl} className="mt-1 block break-all text-cyan-200 underline">
                  {result.devUrl}
                </a>
              </div>
            )}
            <Link href="/login" className="sx-btn-primary mt-4 w-full">
              Back to Login
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="sx-label">Registered Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="researcher@institution.edu"
                className="sx-input"
              />
            </div>
            <button type="submit" disabled={loading} className="sx-btn-primary w-full py-3">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
              Send Reset Link
            </button>
          </form>
        )}

        <div className="mt-5 text-center text-xs">
          <Link href="/login" className="text-cyan-300 hover:underline">
            Return to Login
          </Link>
        </div>
      </div>
    </div>
  );
}
