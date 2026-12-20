"use client";

import React, { useEffect, useState } from "react";
import { Download, Plus, Save, Trash2, CheckCircle2 } from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { SubscriptionGate } from "@/components/SubscriptionGate";
import { apiFetch, downloadBlob, formatDateTime } from "@/lib/api";

interface WritingWorkspaceProps {
  moduleSlug: string;
  title: string;
  subtitle: string;
  sections: { key: string; label: string; placeholder: string; rows?: number }[];
  notice?: string;
}

export const WritingWorkspace: React.FC<WritingWorkspaceProps> = ({
  moduleSlug,
  title,
  subtitle,
  sections,
  notice,
}) => {
  const [docTitle, setDocTitle] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [savedDocs, setSavedDocs] = useState<any[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const load = () =>
    apiFetch<any[]>(`/modules/documents/${moduleSlug}`)
      .then(setSavedDocs)
      .catch(() => {});

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moduleSlug]);

  const saveDoc = async () => {
    if (!docTitle.trim()) {
      setErr("Please enter a document title before saving.");
      return;
    }
    setErr("");
    setMsg("");
    try {
      const payload = {
        module_name: moduleSlug,
        title: docTitle.trim(),
        doc_type: "draft",
        content_json: fields,
      };
      if (editingId) {
        await apiFetch(`/modules/documents/${editingId}`, { method: "PUT", body: JSON.stringify(payload) });
        setMsg("Draft updated in database.");
      } else {
        const res = await apiFetch("/modules/documents", { method: "POST", body: JSON.stringify(payload) });
        setEditingId(res.id);
        setMsg("Draft saved to database.");
      }
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const exportPdf = () =>
    downloadBlob("/modules/documents/export/pdf", `${moduleSlug}.pdf`, {
      method: "POST",
      body: JSON.stringify({
        title: docTitle || title,
        subtitle: `Science Xpert.AI — ${title}`,
        sections: sections.map((s) => ({ heading: s.label, content: fields[s.key] || "(Not yet written)" })),
      }),
    });

  return (
    <DashboardShell featureSlug={moduleSlug}>
      <SubscriptionGate>
        <div className="space-y-6">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <h1 className="text-2xl font-bold text-white">{title}</h1>
              <p className="text-sm text-navy-200">{subtitle}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => { setEditingId(null); setDocTitle(""); setFields({}); setMsg(""); }} className="sx-btn-navy text-xs"><Plus className="h-4 w-4" /> New Draft</button>
              <button onClick={saveDoc} className="sx-btn-primary text-xs"><Save className="h-4 w-4" /> Save Draft</button>
              <button onClick={exportPdf} className="sx-btn-navy text-xs"><Download className="h-4 w-4" /> Export PDF</button>
            </div>
          </div>

          {notice && <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">{notice}</div>}
          {msg && <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-2.5 text-sm text-emerald-200 flex items-center gap-2"><CheckCircle2 className="h-4 w-4" />{msg}</div>}
          {err && <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-sm text-rose-200">{err}</div>}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
            {/* Saved Drafts List */}
            <div className="sx-card p-4 space-y-2 lg:col-span-1 h-fit">
              <div className="text-xs font-bold uppercase tracking-wider text-cyan-300">Saved Drafts ({savedDocs.length})</div>
              {savedDocs.length === 0 ? <p className="text-xs text-navy-300">No saved drafts yet.</p> : savedDocs.map((d) => (
                <div key={d.id} className="rounded-xl border border-navy-600/40 bg-navy-900/70 p-3 text-xs space-y-1">
                  <button
                    onClick={() => { setEditingId(d.id); setDocTitle(d.title); setFields(d.content_json || {}); }}
                    className="text-left font-semibold text-white hover:text-cyan-300 block w-full truncate"
                  >
                    {d.title}
                  </button>
                  <div className="flex items-center justify-between text-[10px] text-navy-400">
                    <span>{formatDateTime(d.updated_at)}</span>
                    <button onClick={async () => { await apiFetch(`/modules/documents/${d.id}`, { method: "DELETE" }); if (editingId === d.id) { setEditingId(null); setDocTitle(""); setFields({}); } load(); }} className="text-rose-400 hover:text-rose-300"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </div>
              ))}
            </div>

            {/* Editor */}
            <div className="sx-card p-6 space-y-4 lg:col-span-3">
              <div>
                <label className="sx-label">Manuscript / Document Title</label>
                <input className="sx-input" placeholder={`Enter ${title} title...`} value={docTitle} onChange={(e) => setDocTitle(e.target.value)} />
              </div>
              {sections.map((sec) => (
                <div key={sec.key}>
                  <label className="sx-label">{sec.label}</label>
                  <textarea
                    rows={sec.rows || 4}
                    className="sx-input"
                    placeholder={sec.placeholder}
                    value={fields[sec.key] || ""}
                    onChange={(e) => setFields({ ...fields, [sec.key]: e.target.value })}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </SubscriptionGate>
    </DashboardShell>
  );
};
