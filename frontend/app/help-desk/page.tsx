"use client";

import React, { useEffect, useState } from "react";
import { LifeBuoy, Send, CheckCircle2 } from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { useAuth } from "@/contexts/AuthContext";
import { apiFetch, formatDateTime } from "@/lib/api";

export default function HelpDeskPage() {
  const { user } = useAuth();
  const [form, setForm] = useState({ name: "", email: "", subject: "", query_category: "Technical Support", message: "" });
  const [tickets, setTickets] = useState<any[]>([]);
  const [resp, setResp] = useState<any>(null);
  const [err, setErr] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (user) {
      setForm((f) => ({ ...f, name: f.name || user.full_name, email: f.email || user.email }));
      apiFetch("/help-desk/my-queries").then(setTickets).catch(() => {});
    }
  }, [user]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setResp(null);
    setSending(true);
    try {
      const r = await apiFetch("/help-desk", { method: "POST", body: JSON.stringify(form) });
      setResp(r);
      setForm((f) => ({ ...f, subject: "", message: "" }));
      if (user) apiFetch("/help-desk/my-queries").then(setTickets).catch(() => {});
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <DashboardShell featureSlug="help-desk" requireAuth={false}>
      <div className="space-y-6 max-w-4xl">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <LifeBuoy className="h-6 w-6 text-cyan-400" /> Help desk
          </h1>
          <p className="text-sm text-navy-200">
            Submit support or scientific inquiries. Queries are saved in PostgreSQL/DB, shown in Admin Control Panel, and trigger SMTP alerts to anmolthakur85011@gmail.com when configured.
          </p>
        </div>

        <form onSubmit={submit} className="sx-card p-6 space-y-4">
          {err && <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-sm text-rose-200">{err}</div>}
          {resp && (
            <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-4 text-sm text-emerald-100">
              <div className="flex items-center gap-2 font-semibold text-emerald-300"><CheckCircle2 className="h-4 w-4" /> Ticket #{resp.id} Submitted</div>
              <p className="mt-1">{resp.message}</p>
              <p className="mt-1 text-xs text-amber-200">
                Email notification: {resp.email_notification_sent ? "Delivered via SMTP" : `Not sent (${resp.email_notification_note})`}
              </p>
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div><label className="sx-label">Name</label><input required className="sx-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div><label className="sx-label">Email</label><input type="email" required className="sx-input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            <div><label className="sx-label">Subject</label><input required className="sx-input" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></div>
            <div>
              <label className="sx-label">Category</label>
              <select className="sx-input" value={form.query_category} onChange={(e) => setForm({ ...form, query_category: e.target.value })}>
                <option>Technical Support</option>
                <option>Scientific Calculation</option>
                <option>DrugXpert Database Request</option>
                <option>Subscription &amp; Payment</option>
                <option>General</option>
              </select>
            </div>
          </div>
          <div><label className="sx-label">Query / Message</label><textarea required minLength={10} rows={5} className="sx-input" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></div>
          <button type="submit" disabled={sending} className="sx-btn-primary">
            <Send className="h-4 w-4" /> {sending ? "Submitting..." : "Submit Query"}
          </button>
        </form>

        {tickets.length > 0 && (
          <div className="sx-card p-6 space-y-3">
            <h2 className="text-lg font-bold text-white">My Previous Queries</h2>
            {tickets.map((t) => (
              <div key={t.id} className="rounded-xl border border-navy-600/40 bg-navy-900/70 p-4 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-white">#{t.id} — {t.subject}</div>
                  <span className="sx-badge bg-cyan-500/20 text-cyan-300 uppercase text-[10px]">{t.status}</span>
                </div>
                <p className="mt-1 text-navy-200">{t.message}</p>
                {t.admin_response && <div className="mt-2 rounded-lg bg-emerald-500/10 border border-emerald-400/30 p-2 text-xs text-emerald-200"><strong>Admin Reply:</strong> {t.admin_response}</div>}
                <div className="mt-1 text-[11px] text-navy-400">{formatDateTime(t.created_at)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
