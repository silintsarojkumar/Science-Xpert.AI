"use client";

import React, { useEffect, useState } from "react";
import { MessageSquareHeart, Send, Star, CheckCircle2 } from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { useAuth } from "@/contexts/AuthContext";
import { apiFetch, formatDateTime } from "@/lib/api";

export default function ReviewsPage() {
  const { user } = useAuth();
  const [form, setForm] = useState({ name: "", email: "", rating: 5, review_title: "", comment: "", feedback_type: "review" });
  const [reviews, setReviews] = useState<any[]>([]);
  const [resp, setResp] = useState<any>(null);
  const [err, setErr] = useState("");
  const [sending, setSending] = useState(false);

  const loadReviews = () => apiFetch<any[]>("/reviews", { auth: "none" }).then(setReviews).catch(() => {});

  useEffect(() => {
    loadReviews();
    if (user) setForm((f) => ({ ...f, name: f.name || user.full_name, email: f.email || user.email }));
  }, [user]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setResp(null);
    setSending(true);
    try {
      const r = await apiFetch("/reviews", { method: "POST", body: JSON.stringify(form) });
      setResp(r);
      setForm((f) => ({ ...f, review_title: "", comment: "" }));
      loadReviews();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <DashboardShell featureSlug="reviews-comments" requireAuth={false}>
      <div className="space-y-6 max-w-4xl">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <MessageSquareHeart className="h-6 w-6 text-cyan-400" /> Reviews &amp; comments
          </h1>
          <p className="text-sm text-navy-200">Share your experience, feedback, or feature suggestions with the Science Xpert.AI team.</p>
        </div>

        <form onSubmit={submit} className="sx-card p-6 space-y-4">
          {err && <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-sm text-rose-200">{err}</div>}
          {resp && (
            <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-4 text-sm text-emerald-100">
              <div className="flex items-center gap-2 font-semibold text-emerald-300"><CheckCircle2 className="h-4 w-4" /> Submitted</div>
              <p className="mt-1">{resp.message}</p>
              <p className="mt-1 text-xs text-amber-200">
                Email alert: {resp.email_notification_sent ? "Delivered via SMTP" : `Not sent (${resp.email_notification_note})`}
              </p>
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div><label className="sx-label">Name</label><input required className="sx-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div><label className="sx-label">Email</label><input type="email" required className="sx-input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            <div>
              <label className="sx-label">Feedback Type</label>
              <select className="sx-input" value={form.feedback_type} onChange={(e) => setForm({ ...form, feedback_type: e.target.value })}>
                <option value="review">Review</option>
                <option value="comment">Comment</option>
                <option value="feedback">Feedback</option>
              </select>
            </div>
            <div>
              <label className="sx-label">Rating</label>
              <select className="sx-input" value={form.rating} onChange={(e) => setForm({ ...form, rating: Number(e.target.value) })}>
                {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} Star{n > 1 ? "s" : ""}</option>)}
              </select>
            </div>
          </div>
          <div><label className="sx-label">Title</label><input className="sx-input" value={form.review_title} onChange={(e) => setForm({ ...form, review_title: e.target.value })} placeholder="Brief summary" /></div>
          <div><label className="sx-label">Comment</label><textarea required rows={4} className="sx-input" value={form.comment} onChange={(e) => setForm({ ...form, comment: e.target.value })} /></div>
          <button type="submit" disabled={sending} className="sx-btn-primary">
            <Send className="h-4 w-4" /> Submit Feedback
          </button>
        </form>

        <div className="space-y-3">
          <h2 className="text-lg font-bold text-white">Community Reviews &amp; Feedback ({reviews.length})</h2>
          {reviews.map((r) => (
            <div key={r.id} className="sx-card p-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-white">{r.review_title || r.feedback_type.toUpperCase()}</div>
                  <div className="text-xs text-navy-300">By {r.name} • {formatDateTime(r.created_at)}</div>
                </div>
                <div className="flex items-center gap-0.5 text-amber-300">
                  {Array.from({ length: r.rating }).map((_, i) => <Star key={i} className="h-4 w-4 fill-amber-300" />)}
                </div>
              </div>
              <p className="mt-2 text-sm text-navy-100">{r.comment}</p>
            </div>
          ))}
        </div>
      </div>
    </DashboardShell>
  );
}
