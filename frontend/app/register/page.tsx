"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, UserPlus } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { apiFetch } from "@/lib/api";

export default function RegisterPage() {
  const [form, setForm] = useState({ full_name: "", email: "", institution: "", password: "", confirm_password: "" });
  const [error, setError] = useState("");
  const [success, setSuccess] = useState<{ message: string; devUrl?: string; note?: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (form.password !== form.confirm_password) {
      setError("Password and Confirm Password do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<any>("/auth/register", { auth: "none", method: "POST", body: JSON.stringify(form) });
      setSuccess({ message: res.message, devUrl: res.dev_verification_url, note: res.email_delivery_note });
    } catch (err: any) {
      setError(err.message || "Registration failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-navy-950 grid grid-cols-1 lg:grid-cols-12">
      <div className="hidden lg:flex lg:col-span-5 flex-col justify-between border-r border-navy-600/35 bg-navy-900 p-10 lab-grid-bg">
        <Link href="/"><BrandLogo size="md" showSubtitle /></Link>
        <div className="space-y-4">
          <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-blue-300">
            New Account
          </div>
          <h2 className="text-2xl font-semibold tracking-tight text-white">
            Register for a Science Xpert.AI workspace.
          </h2>
          <p className="text-sm leading-relaxed text-navy-200">
            Accounts use secure bcrypt hashing and email-link verification. Mobile OTP is not required.
          </p>
        </div>
        <div className="text-xs text-navy-400">Protected by backend RBAC &amp; rate limiting</div>
      </div>

      <div className="lg:col-span-7 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-lg sx-card-3d p-8">
          <div className="mb-6 lg:hidden"><Link href="/"><BrandLogo size="md" showSubtitle /></Link></div>
          <h1 className="text-xl font-semibold text-white">Create Researcher Account</h1>
          <p className="mt-1 text-xs text-navy-300">Email verification required before first sign in (no OTP).</p>

          {error && <div className="mt-4 rounded-lg border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200">{error}</div>}

          {success ? (
            <div className="mt-6 rounded-xl border border-emerald-500/35 bg-emerald-950/35 p-5 text-xs text-emerald-100 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" /> Account Created
              </div>
              <p>{success.message}</p>
              {success.note && <p className="text-amber-200/90">Email delivery: {success.note}</p>}
              {success.devUrl && (
                <div className="rounded-lg border border-navy-600/60 bg-navy-950 p-3">
                  <div className="font-semibold text-blue-300">Local Verification Link:</div>
                  <a href={success.devUrl} className="mt-1 block break-all font-mono text-blue-200 underline">{success.devUrl}</a>
                </div>
              )}
              <Link href="/login" className="sx-btn-primary w-full mt-2">Go to Sign In</Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div><label className="sx-label">Full Name</label><input required className="sx-input" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} placeholder="Dr. Saroj Kumar" /></div>
              <div><label className="sx-label">Email Address</label><input type="email" required className="sx-input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@university.edu" /></div>
              <div><label className="sx-label">Institution / Organization</label><input required className="sx-input" value={form.institution} onChange={(e) => setForm({ ...form, institution: e.target.value })} placeholder="Institute or Laboratory" /></div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div><label className="sx-label">Password</label><input type="password" required minLength={8} className="sx-input" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="A-Z, a-z, 0-9 (8+)" /></div>
                <div><label className="sx-label">Confirm Password</label><input type="password" required minLength={8} className="sx-input" value={form.confirm_password} onChange={(e) => setForm({ ...form, confirm_password: e.target.value })} placeholder="Repeat password" /></div>
              </div>
              <button type="submit" disabled={submitting} className="sx-btn-primary w-full py-2.5">
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                Register Account
              </button>
            </form>
          )}

          <div className="mt-5 border-t border-navy-600/40 pt-4 text-center text-xs text-navy-300">
            Already have an account?{" "}
            <Link href="/login" className="font-semibold text-blue-300 hover:underline">Sign In</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
