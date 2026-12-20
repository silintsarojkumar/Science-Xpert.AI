"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useAuth } from "@/contexts/AuthContext";

export default function AdminLoginPage() {
  const router = useRouter();
  const { loginAdmin } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await loginAdmin(email, password);
      router.push("/admin");
    } catch (err: any) {
      setError(err.message || "Admin authentication failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-navy-950 grid grid-cols-1 lg:grid-cols-12">
      <div className="hidden lg:flex lg:col-span-5 flex-col justify-between border-r border-navy-600/35 bg-navy-900 p-10 lab-grid-bg">
        <Link href="/"><BrandLogo size="md" showSubtitle /></Link>
        <div className="space-y-4">
          <div className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.16em] text-amber-300">
            <ShieldCheck className="h-3.5 w-3.5" /> Restricted Console
          </div>
          <h2 className="text-2xl font-semibold tracking-tight text-white">
            Administrator Control Panel
          </h2>
          <p className="text-sm leading-relaxed text-navy-200">
            Manage users, login logs, SEO metadata, feature briefings, subscription pricing,
            payment verification, HSP solvent/polymer records, and platform security settings.
          </p>
        </div>
        <div className="text-xs text-navy-400">No public admin registration · No OTP</div>
      </div>

      <div className="lg:col-span-7 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md sx-card-3d p-8">
          <div className="mb-6 lg:hidden"><Link href="/"><BrandLogo size="md" showSubtitle /></Link></div>
          <h1 className="text-xl font-semibold text-white">Admin Sign In</h1>
          <p className="mt-1 text-xs text-navy-300">Separate role-protected administrator authentication.</p>

          {error && <div className="mt-4 rounded-lg border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200">{error}</div>}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="sx-label">Admin Email ID</label>
              <input type="email" required className="sx-input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@sciencexpert.ai" />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="sx-label mb-0">Password</label>
                <Link href="/forgot-password" className="text-[11px] font-medium text-amber-300 hover:underline">Forgot password?</Link>
              </div>
              <input type="password" required className="sx-input" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter admin password" />
            </div>
            <button type="submit" disabled={submitting} className="sx-btn-primary w-full py-2.5">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              Open Admin Console
            </button>
          </form>

          <div className="mt-6 border-t border-navy-600/40 pt-4 text-center text-xs">
            <Link href="/login" className="text-navy-300 hover:text-white">← Back to User Sign In</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
