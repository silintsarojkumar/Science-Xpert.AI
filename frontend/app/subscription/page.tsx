"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, CreditCard, QrCode, ShieldAlert } from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { apiFetch, BACKEND_ORIGIN, formatDateTime, formatINR } from "@/lib/api";

export default function SubscriptionPage() {
  const [status, setStatus] = useState<any>(null);
  const [plansData, setPlansData] = useState<any>(null);
  const [pmData, setPmData] = useState<any>(null);
  const [payments, setPayments] = useState<any[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<any>(null);
  const [txRef, setTxRef] = useState("");
  const [payerName, setPayerName] = useState("");
  const [payerUpi, setPayerUpi] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadAll = () => {
    apiFetch("/subscriptions/status").then(setStatus).catch(() => {});
    apiFetch("/subscriptions/plans", { auth: "none" }).then((d) => {
      setPlansData(d);
      if (d?.plans?.length && !selectedPlan) setSelectedPlan(d.plans[0]);
    });
    apiFetch("/subscriptions/active-payment-method", { auth: "none" }).then(setPmData);
    apiFetch("/subscriptions/my-payments").then(setPayments).catch(() => {});
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan) return;
    setMsg("");
    setErr("");
    setSubmitting(true);
    try {
      const res = await apiFetch("/subscriptions/submit-payment", {
        method: "POST",
        body: JSON.stringify({
          plan_id: selectedPlan.id,
          transaction_reference: txRef,
          payer_name: payerName || undefined,
          payer_upi: payerUpi || undefined,
          payment_method_used: pmData?.active_method?.method_type?.toUpperCase() || "UPI",
        }),
      });
      setMsg(res.message);
      setTxRef("");
      loadAll();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const pm = pmData?.active_method;

  return (
    <DashboardShell featureSlug="subscription">
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <CreditCard className="h-6 w-6 text-cyan-400" /> Subscription &amp; Payment
          </h1>
          <p className="text-sm text-navy-200">
            Configure and submit INR subscription payments. Subscriptions activate ONLY after verified payment approval.
          </p>
        </div>

        {/* Status Banner */}
        <div className="sx-card p-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-cyan-300">Current Access Status</div>
            <div className="mt-1 text-lg font-bold text-white">
              {status?.subscription_enforced ? (status?.has_access ? "Active Subscription" : status?.message) : "Free Mode (Subscription Enforcement is OFF)"}
            </div>
            {status?.active_subscription && (
              <div className="text-xs text-emerald-300 mt-1">
                {status.active_subscription.plan_name} • Valid until {formatDateTime(status.active_subscription.ends_at)}
              </div>
            )}
          </div>
          <Link href="/payment" className="sx-btn-navy text-xs">Open Dedicated Payment View</Link>
        </div>

        {/* Plans */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(plansData?.plans || []).map((p: any) => {
            const active = selectedPlan?.id === p.id;
            return (
              <button
                key={p.id}
                onClick={() => setSelectedPlan(p)}
                className={`sx-card p-5 text-left transition ${
                  active ? "border-cyan-400 shadow-glow-cyan bg-navy-750/90" : "hover:border-navy-400"
                }`}
              >
                <div className="text-xs font-mono uppercase text-cyan-300">{p.code}</div>
                <div className="mt-1 text-lg font-bold text-white">{p.name}</div>
                <div className="mt-3 text-3xl font-extrabold text-cyan-300">{formatINR(p.amount_inr)}</div>
                <p className="mt-2 text-xs text-navy-200">{p.description}</p>
              </button>
            );
          })}
        </div>

        {/* Active Payment Method + Submission */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="sx-card p-6 space-y-4">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <QrCode className="h-5 w-5 text-cyan-400" /> Active Payment Details
            </h2>
            {pm ? (
              <div className="space-y-3 text-sm">
                <div className="rounded-xl border border-cyan-400/35 bg-navy-950/70 p-4 space-y-1.5">
                  <div className="font-bold text-white">{pm.label}</div>
                  {pm.upi_id && <div><span className="text-navy-300">UPI ID:</span> <span className="font-mono font-semibold text-cyan-300 select-all">{pm.upi_id}</span></div>}
                  {pm.upi_number && <div><span className="text-navy-300">UPI Number:</span> <span className="font-mono text-white">{pm.upi_number}</span></div>}
                  {pm.account_holder && <div><span className="text-navy-300">Account Holder:</span> <span className="text-white">{pm.account_holder}</span></div>}
                  {pm.bank_name && <div><span className="text-navy-300">Bank:</span> <span className="text-white">{pm.bank_name}</span></div>}
                  {pm.account_number && <div><span className="text-navy-300">A/C No:</span> <span className="font-mono text-white">{pm.account_number}</span></div>}
                  {pm.ifsc_code && <div><span className="text-navy-300">IFSC:</span> <span className="font-mono text-white">{pm.ifsc_code}</span></div>}
                  {pm.notes && <p className="pt-2 text-xs text-navy-200">{pm.notes}</p>}
                </div>
                {pm.image_url && (
                  <div className="rounded-xl border border-navy-600/50 bg-white p-3 inline-block">
                    <img src={`${BACKEND_ORIGIN}${pm.image_url}`} alt="Active Payment QR Code" className="max-h-56 object-contain" />
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-navy-300">No active payment method configured by admin yet.</p>
            )}
            <div className="flex items-start gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 p-3 text-xs text-amber-200">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{pmData?.verification_mode}</span>
            </div>
          </div>

          <form onSubmit={submitPayment} className="sx-card p-6 space-y-4">
            <h2 className="text-lg font-bold text-white">Submit Payment for Verification</h2>
            {selectedPlan && (
              <div className="rounded-xl bg-navy-900/80 border border-navy-600/50 px-4 py-2.5 text-sm">
                Selected Plan: <strong className="text-white">{selectedPlan.name}</strong> —{" "}
                <strong className="text-cyan-300">{formatINR(selectedPlan.amount_inr)}</strong>
              </div>
            )}
            {msg && <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-2.5 text-sm text-emerald-200 flex items-center gap-2"><CheckCircle2 className="h-4 w-4" />{msg}</div>}
            {err && <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-2.5 text-sm text-rose-200">{err}</div>}
            <div>
              <label className="sx-label">UTR / Transaction Reference ID</label>
              <input required className="sx-input" value={txRef} onChange={(e) => setTxRef(e.target.value)} placeholder="e.g. 12-digit UPI UTR number" />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="sx-label">Payer Name</label>
                <input className="sx-input" value={payerName} onChange={(e) => setPayerName(e.target.value)} placeholder="Name on bank/UPI" />
              </div>
              <div>
                <label className="sx-label">Payer UPI ID (Optional)</label>
                <input className="sx-input" value={payerUpi} onChange={(e) => setPayerUpi(e.target.value)} placeholder="you@upi" />
              </div>
            </div>
            <button type="submit" disabled={submitting || !selectedPlan} className="sx-btn-primary w-full py-3">
              {submitting ? "Submitting..." : "Submit Transaction for Admin Verification"}
            </button>
          </form>
        </div>

        {/* My Payment History */}
        <div className="sx-card p-6">
          <h2 className="text-lg font-bold text-white mb-4">My Payment Submissions</h2>
          {payments.length === 0 ? (
            <p className="text-sm text-navy-300">No payment submissions yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-navy-600/60 text-xs uppercase text-navy-300">
                  <tr>
                    <th className="py-2 pr-4">Plan</th>
                    <th className="py-2 pr-4">Amount</th>
                    <th className="py-2 pr-4">Reference</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">Submitted</th>
                    <th className="py-2">Admin Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-navy-700/50">
                  {payments.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 pr-4 font-medium text-white">{r.plan_name}</td>
                      <td className="py-2.5 pr-4 text-cyan-300">{r.formatted_inr}</td>
                      <td className="py-2.5 pr-4 font-mono text-xs">{r.transaction_reference}</td>
                      <td className="py-2.5 pr-4">
                        <span className={`sx-badge ${r.verification_status === "approved" ? "bg-emerald-500/20 text-emerald-300" : r.verification_status === "rejected" ? "bg-rose-500/20 text-rose-300" : "bg-amber-500/20 text-amber-300"}`}>
                          {r.verification_status}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-navy-200">{formatDateTime(r.created_at)}</td>
                      <td className="py-2.5 text-xs text-navy-200">{r.admin_remarks || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </DashboardShell>
  );
}
