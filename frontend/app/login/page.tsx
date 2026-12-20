"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, LogIn, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useAuth } from "@/contexts/AuthContext";

export default function LoginPage() {
  const router = useRouter();
  const { loginUser } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await loginUser(email, password);
      router.push("/dashboard");
    } catch (err: any) {
      setError(err.message || "Login failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-navy-950 grid grid-cols-1 lg:grid-cols-12">
      {/* Left architectural reference rail */}
      <div className="hidden lg:flex lg:col-span-5 flex-col justify-between border-r border-navy-600/35 bg-navy-900 p-10 lab-grid-bg">
        <Link href="/"><BrandLogo size="md" showSubtitle /></Link>
        <div className="space-y-4">
          <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-blue-300">
            Researcher Access
          </div>
          <h2 className="text-2xl font-semibold tracking-tight text-white">
            Sign in to your analytical &amp; formulation workspace.
          </h2>
          <p className="text-sm leading-relaxed text-navy-200">
            Access DilutionXpert validation calculators, DrugXpert Hansen solubility rankings,
            saved IMRaD drafts, reference libraries, and Shree AI Assistant.
          </p>
          <div className="border-t border-navy-600/40 pt-4 font-mono text-[11px] text-navy-300 space-y-1">
            <div>Formula · C₁V₁ = C₂V₂ · LOD = 3.3σ / S</div>
            <div>HSP · Ra = √[4ΔδD² + ΔδP² + ΔδH²]</div>
          </div>
        </div>
        <div className="text-xs text-navy-400">Science Xpert.AI · Developed by Anmol Rajan</div>
      </div>

      {/* Right form */}
      <div className="lg:col-span-7 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md sx-card-3d p-8">
          <div className="mb-6 lg:hidden">
            <Link href="/"><BrandLogo size="md" showSubtitle /></Link>
          </div>
          <h1 className="text-xl font-semibold text-white">User Sign In</h1>
          <p className="mt-1 text-xs text-navy-300">
            Enter your verified email and password to continue.
          </p>

          {error && (
            <div className="mt-4 rounded-lg border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="sx-label">Email Address</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="researcher@institution.edu" className="sx-input" />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="sx-label mb-0">Password</label>
                <Link href="/forgot-password" className="text-[11px] font-medium text-blue-300 hover:underline">
                  Forgot password?
                </Link>
              </div>
              <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter password" className="sx-input" />
            </div>
            <button type="submit" disabled={submitting} className="sx-btn-primary w-full py-2.5">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
              Sign In
            </button>
          </form>

          <div className="mt-6 flex items-center justify-between border-t border-navy-600/40 pt-4 text-xs text-navy-300">
            <span>
              No account?{" "}
              <Link href="/register" className="font-semibold text-blue-300 hover:underline">
                Register
              </Link>
            </span>
            <Link href="/admin/login" className="inline-flex items-center gap-1 text-amber-300/90 hover:underline">
              <ShieldCheck className="h-3.5 w-3.5" />
              Admin Console
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
