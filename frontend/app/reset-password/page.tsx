"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { KeyRound, Loader2, CheckCircle2 } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { apiFetch } from "@/lib/api";

function ResetPasswordInner() {
  const params = useSearchParams();
  const token = params.get("token") || "";
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>("/auth/reset-password", {
        auth: "none",
        method: "POST",
        body: JSON.stringify({ token, new_password: newPassword, confirm_password: confirmPassword }),
      });
      setSuccess(res.message);
    } catch (err: any) {
      setError(err.message || "Reset failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-md sx-card-3d p-8">
      <div className="mb-6 flex justify-center">
        <BrandLogo size="md" showSubtitle />
      </div>
      <h1 className="text-center text-2xl font-bold text-white">Reset Password</h1>
      {error && <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-sm text-rose-200">{error}</div>}
      {success ? (
        <div className="mt-6 rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-4 text-center text-sm text-emerald-100">
          <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-emerald-400" />
          {success}
          <Link href="/login" className="sx-btn-primary mt-4 w-full">
            Go to Login
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="sx-label">New Password</label>
            <input type="password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="sx-input" />
          </div>
          <div>
            <label className="sx-label">Confirm New Password</label>
            <input type="password" required minLength={8} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="sx-input" />
          </div>
          <button type="submit" disabled={loading || !token} className="sx-btn-primary w-full py-3">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            Update Password
          </button>
        </form>
      )}
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen lab-grid-bg flex items-center justify-center px-4">
      <Suspense fallback={<div className="sx-card p-6">Loading...</div>}>
        <ResetPasswordInner />
      </Suspense>
    </div>
  );
}
