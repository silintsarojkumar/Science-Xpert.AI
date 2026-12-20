"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, LogOut, Mail, Save, User as UserIcon } from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { useAuth } from "@/contexts/AuthContext";
import { apiFetch, formatDateTime } from "@/lib/api";

export default function ProfilePage() {
  const router = useRouter();
  const { user, refreshUser, logoutUser } = useAuth();
  const [form, setForm] = useState({
    full_name: "",
    institution: "",
    department: "",
    designation: "",
    bio: "",
    phone: "",
  });
  const [pw, setPw] = useState({ current_password: "", new_password: "", confirm_password: "" });
  const [emailReq, setEmailReq] = useState({ new_email: "", current_password: "" });
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    if (user) {
      setForm({
        full_name: user.full_name || "",
        institution: user.institution || "",
        department: user.profile?.department || "",
        designation: user.profile?.designation || "",
        bio: user.profile?.bio || "",
        phone: user.profile?.phone || "",
      });
    }
  }, [user]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    setErr("");
    try {
      const res = await apiFetch("/auth/profile", { method: "PUT", body: JSON.stringify(form) });
      setMsg(res.message);
      await refreshUser();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const changePw = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    setErr("");
    try {
      const res = await apiFetch("/auth/change-password", { method: "POST", body: JSON.stringify(pw) });
      setMsg(res.message);
      setPw({ current_password: "", new_password: "", confirm_password: "" });
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const changeEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    setErr("");
    try {
      const res = await apiFetch("/auth/request-email-change", { method: "POST", body: JSON.stringify(emailReq) });
      setMsg(res.message + (res.dev_verification_url ? ` (Dev link: ${res.dev_verification_url})` : ""));
      setEmailReq({ new_email: "", current_password: "" });
      await refreshUser();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  return (
    <DashboardShell featureSlug="profile">
      <div className="space-y-6 max-w-4xl">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white flex items-center gap-2">
              <UserIcon className="h-6 w-6 text-cyan-400" /> Researcher Profile
            </h1>
            <p className="text-sm text-navy-200">Manage your account details, password, and subscription status.</p>
          </div>
          <button
            onClick={async () => {
              await logoutUser();
              router.push("/login");
            }}
            className="sx-btn-danger"
          >
            <LogOut className="h-4 w-4" /> Log Out
          </button>
        </div>

        {msg && <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-3 text-sm text-emerald-200 break-all">{msg}</div>}
        {err && <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-sm text-rose-200">{err}</div>}

        {/* Account & Subscription Summary */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="sx-card p-5 space-y-2 text-sm">
            <div className="text-xs font-bold uppercase tracking-wider text-cyan-300">Account Overview</div>
            <div><span className="text-navy-300">Registered Email:</span> <span className="font-semibold text-white">{user?.email}</span></div>
            {user?.pending_email && <div className="text-xs text-amber-300">Pending verification: {user.pending_email}</div>}
            <div><span className="text-navy-300">Account Created:</span> <span className="text-white">{formatDateTime(user?.created_at)}</span></div>
            <div><span className="text-navy-300">Last Login:</span> <span className="text-white">{formatDateTime(user?.last_login_at)}</span></div>
          </div>
          <div className="sx-card p-5 space-y-2 text-sm">
            <div className="text-xs font-bold uppercase tracking-wider text-cyan-300">Subscription Summary</div>
            <div><span className="text-navy-300">Plan:</span> <span className="font-semibold text-white">{user?.subscription?.plan_name || "No active plan"}</span></div>
            <div><span className="text-navy-300">Status:</span> <span className="uppercase font-semibold text-cyan-300">{user?.subscription?.status || "none"}</span></div>
            <div><span className="text-navy-300">Expiration Date:</span> <span className="text-white">{formatDateTime(user?.subscription?.ends_at)}</span></div>
            {user?.subscription?.message && <div className="text-xs text-amber-300">{user.subscription.message}</div>}
          </div>
        </div>

        {/* Edit Profile */}
        <form onSubmit={saveProfile} className="sx-card p-6 space-y-4">
          <h2 className="text-lg font-bold text-white">Update Profile Information</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="sx-label">Full Name</label>
              <input className="sx-input" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
            </div>
            <div>
              <label className="sx-label">Institution / Organization</label>
              <input className="sx-input" required value={form.institution} onChange={(e) => setForm({ ...form, institution: e.target.value })} />
            </div>
            <div>
              <label className="sx-label">Department</label>
              <input className="sx-input" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
            </div>
            <div>
              <label className="sx-label">Designation</label>
              <input className="sx-input" value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className="sx-label">Contact Number (Phone)</label>
              <input type="tel" className="sx-input" placeholder="+91 98XXXXXXXX" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="sx-label">Research Bio</label>
            <textarea rows={3} className="sx-input" value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
          </div>
          <button type="submit" className="sx-btn-primary">
            <Save className="h-4 w-4" /> Save Profile Changes
          </button>
        </form>

        {/* Change Password */}
        <form onSubmit={changePw} className="sx-card p-6 space-y-4">
          <h2 className="text-lg font-bold text-white flex items-center gap-2"><KeyRound className="h-5 w-5 text-cyan-400" /> Change Password</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="sx-label">Current Password</label>
              <input type="password" required className="sx-input" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} />
            </div>
            <div>
              <label className="sx-label">New Password</label>
              <input type="password" required minLength={8} className="sx-input" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} />
            </div>
            <div>
              <label className="sx-label">Confirm Password</label>
              <input type="password" required minLength={8} className="sx-input" value={pw.confirm_password} onChange={(e) => setPw({ ...pw, confirm_password: e.target.value })} />
            </div>
          </div>
          <button type="submit" className="sx-btn-navy">Update Password</button>
        </form>

        {/* Request Email Change */}
        <form onSubmit={changeEmail} className="sx-card p-6 space-y-4">
          <h2 className="text-lg font-bold text-white flex items-center gap-2"><Mail className="h-5 w-5 text-cyan-400" /> Change Email (Requires Verification)</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="sx-label">New Email Address</label>
              <input type="email" required className="sx-input" value={emailReq.new_email} onChange={(e) => setEmailReq({ ...emailReq, new_email: e.target.value })} />
            </div>
            <div>
              <label className="sx-label">Current Password</label>
              <input type="password" required className="sx-input" value={emailReq.current_password} onChange={(e) => setEmailReq({ ...emailReq, current_password: e.target.value })} />
            </div>
          </div>
          <button type="submit" className="sx-btn-navy">Send Verification Link</button>
        </form>
      </div>
    </DashboardShell>
  );
}
