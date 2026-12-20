"use client";

import React, { useState } from "react";
import {
  Bot,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSearch,
  Loader2,
  ShieldAlert,
  Upload,
} from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { SubscriptionGate } from "@/components/SubscriptionGate";
import { apiFetch, downloadBlob } from "@/lib/api";

function aiBandCls(band: string) {
  if (band === "Elevated") return "border-rose-400/45 bg-rose-950/45 text-rose-200";
  if (band === "Moderate") return "border-amber-400/45 bg-amber-950/40 text-amber-200";
  return "border-emerald-400/35 bg-emerald-950/35 text-emerald-200";
}

function aiHighlightBg(score: number) {
  if (score >= 65) return "bg-rose-500/25 border-b border-rose-400/70 text-rose-100";
  if (score >= 35) return "bg-amber-500/20 border-b border-amber-400/60 text-amber-100";
  return "";
}

function plagHighlightBg(matchType: string) {
  if (matchType === "Exact phrase match" || matchType === "Internal duplicate") {
    return "bg-rose-500/25 border-b border-rose-400/70 text-rose-100";
  }
  if (matchType === "Close paraphrase") {
    return "bg-blue-500/25 border-b border-blue-400/70 text-blue-100";
  }
  return "";
}

export default function AiPlagXpertPage() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [checkOpenWeb, setCheckOpenWeb] = useState(true);
  const [excludeQuotes, setExcludeQuotes] = useState(true);
  const [excludeBib, setExcludeBib] = useState(true);
  const [showCompare, setShowCompare] = useState(false);
  const [sourceLabel, setSourceLabel] = useState("Supplied Comparison Source");
  const [sourceText, setSourceText] = useState("");
  const [pastedText, setPastedText] = useState("");

  const [dual, setDual] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<"ai" | "plag">("ai");
  const [aiFilter, setAiFilter] = useState<"all" | "flagged" | "elevated">("all");
  const [plagFilter, setPlagFilter] = useState<"all" | "matched">("all");

  const [busy, setBusy] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const runDualAnalysisOnFile = async (file: File) => {
    setSelectedFile(file);
    setBusy(true);
    setErr("");
    setMsg("");
    const fd = new FormData();
    fd.append("file", file);
    fd.append("check_open_web", String(checkOpenWeb));
    fd.append("exclude_quotes", String(excludeQuotes));
    fd.append("exclude_bibliography", String(excludeBib));
    fd.append("comparison_source_label", sourceLabel);
    fd.append("comparison_source_text", sourceText);
    try {
      const res = await apiFetch<any>("/modules/ai-plag/analyze-file", {
        method: "POST",
        body: fd,
      });
      setDual(res);
      setMsg(
        `Generated separate AI Report (${res.ai_report.overall_score}% heuristic) and Plagiarism Report (${res.plag_report.overall_similarity_pct}% similarity across ${res.plag_report.corpus_sources_checked} checked source(s)) for "${res.filename}".`
      );
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const runOnPastedText = async () => {
    if (pastedText.trim().length < 20) {
      setErr("Paste at least 20 characters of text to analyze.");
      return;
    }
    const blob = new Blob([pastedText], { type: "text/plain" });
    const fakeFile = new File([blob], "pasted-manuscript.txt", { type: "text/plain" });
    await runDualAnalysisOnFile(fakeFile);
  };

  const ai = dual?.ai_report;
  const plag = dual?.plag_report;

  const visibleAiSentences = (ai?.sentences || []).filter((s: any) => {
    if (aiFilter === "elevated") return s.score >= 65;
    if (aiFilter === "flagged") return s.score >= 35;
    return true;
  });

  const visiblePlagSentences = (plag?.sentences || []).filter((s: any) => {
    if (plagFilter === "matched") return s.match_type !== "Original";
    return true;
  });

  const exportAiPdf = () => {
    if (!dual) return;
    downloadBlob("/modules/ai-plag/export-ai-pdf", "ai-content-report.pdf", {
      method: "POST",
      body: JSON.stringify({ filename: dual.filename, report: dual.ai_report }),
    });
  };

  const exportPlagPdf = () => {
    if (!dual) return;
    downloadBlob("/modules/ai-plag/export-plag-pdf", "similarity-plagiarism-report.pdf", {
      method: "POST",
      body: JSON.stringify({ filename: dual.filename, report: dual.plag_report }),
    });
  };

  return (
    <DashboardShell featureSlug="ai-plag-xpert">
      <SubscriptionGate>
        <div className="space-y-6">
          <div className="border-b border-navy-600/30 pb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-white flex items-center gap-2">
                <ShieldAlert className="h-6 w-6 text-blue-300" /> AI &amp; Plag Xpert
              </h1>
              <p className="mt-1 text-sm text-navy-300">
                Upload a Word (.docx) or PDF manuscript — automatically generates a <strong className="text-white">separate AI Report</strong> and a <strong className="text-white">separate Plagiarism / Similarity Report</strong> covering every sentence, line, and paragraph, each downloadable as PDF.
              </p>
            </div>
            {dual && (
              <div className="flex flex-wrap gap-2">
                <button onClick={exportAiPdf} className="sx-btn-navy text-xs">
                  <Download className="h-3.5 w-3.5" /> AI Report PDF
                </button>
                <button onClick={exportPlagPdf} className="sx-btn-primary text-xs">
                  <Download className="h-3.5 w-3.5" /> Plag Report PDF
                </button>
              </div>
            )}
          </div>

          <div className="rounded-lg border border-amber-500/30 bg-amber-950/25 px-4 py-2.5 text-xs text-amber-100">
            <strong>Transparency Notice:</strong> Plagiarism matching checks live open scholarly abstracts (<strong>OpenAlex, Crossref, Europe PMC</strong>) + internal duplicates + any supplied source text — it does <em>not</em> query Turnitin&apos;s private paywalled archive. AI scores are probabilistic stylometric heuristics (burstiness, diversity, passive symmetry &amp; cliché density), not definitive proof of AI authorship.
          </div>

          {msg && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-4 py-2 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" /> {msg}
            </div>
          )}
          {err && <div className="rounded-lg border border-rose-500/35 bg-rose-950/40 px-4 py-2 text-xs text-rose-200">{err}</div>}

          {/* WORD / PDF AUTO-RUN UPLOAD ZONE */}
          <div className="sx-card-3d p-5 space-y-4">
            <div
              onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const f = e.dataTransfer.files?.[0];
                if (f) runDualAnalysisOnFile(f);
              }}
              className={`rounded-xl border border-dashed p-7 text-center transition ${
                dragActive ? "border-blue-400 bg-blue-950/35" : "border-navy-500/70 bg-navy-950/60"
              }`}
            >
              {busy ? (
                <Loader2 className="h-8 w-8 animate-spin text-blue-300 mx-auto mb-2" />
              ) : (
                <Upload className="h-8 w-8 text-blue-300 mx-auto mb-2" />
              )}
              <div className="text-sm font-semibold text-white">
                {busy
                  ? `Analyzing "${selectedFile?.name}" — generating separate AI & Plagiarism reports...`
                  : selectedFile
                  ? `Uploaded: ${selectedFile.name} (upload another to re-run automatically)`
                  : "Drop Word (.docx) or PDF manuscript here — reports generate automatically"}
              </div>
              <p className="mt-1 text-xs text-navy-400">
                Supports .docx, .pdf, .txt (max 25 MB; for legacy .doc save as .docx or .pdf)
              </p>
              <label className={`sx-btn-primary mt-4 inline-flex cursor-pointer text-xs ${busy ? "opacity-60 pointer-events-none" : ""}`}>
                <Upload className="h-3.5 w-3.5" /> Choose Word / PDF Manuscript
                <input
                  type="file"
                  accept=".docx,.doc,.pdf,.txt,.md"
                  disabled={busy}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) runDualAnalysisOnFile(f);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-navy-200">
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={checkOpenWeb} onChange={(e) => setCheckOpenWeb(e.target.checked)} />
                  Check open scholarly corpus (OpenAlex, Crossref, Europe PMC)
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={excludeQuotes} onChange={(e) => setExcludeQuotes(e.target.checked)} />
                  Exclude quotes
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={excludeBib} onChange={(e) => setExcludeBib(e.target.checked)} />
                  Exclude bibliography
                </label>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setShowCompare(!showCompare)} className="text-blue-300 hover:underline">
                  {showCompare ? "Hide extra source / paste" : "+ Add comparison source or paste text"}
                </button>
                {selectedFile && (
                  <button disabled={busy} onClick={() => runDualAnalysisOnFile(selectedFile)} className="sx-btn-navy px-2.5 py-1 text-[11px]">
                    Re-run
                  </button>
                )}
              </div>
            </div>

            {showCompare && (
              <div className="grid grid-cols-1 gap-3 border-t border-navy-600/30 pt-4 lg:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="sx-label mb-0">Optional Comparison Source Text</label>
                  <input className="sx-input text-xs" value={sourceLabel} onChange={(e) => setSourceLabel(e.target.value)} placeholder="Source Label" />
                  <textarea rows={4} className="sx-input text-xs" placeholder="Paste any reference passage to compare directly..." value={sourceText} onChange={(e) => setSourceText(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <label className="sx-label mb-0">Or Paste Manuscript Text Directly</label>
                  <textarea rows={5} className="sx-input text-xs" placeholder="Paste manuscript text (min 20 chars) if not uploading a file..." value={pastedText} onChange={(e) => setPastedText(e.target.value)} />
                  <button disabled={busy} onClick={runOnPastedText} className="sx-btn-navy text-xs">
                    Run Dual Reports on Pasted Text
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* TWO SEPARATE REPORT SUMMARY CARDS */}
          {dual && ai && plag && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {/* AI Report Card */}
                <div
                  onClick={() => setActiveTab("ai")}
                  className={`sx-card p-5 cursor-pointer transition space-y-3 ${
                    activeTab === "ai" ? "border-blue-400/70 bg-navy-800/70" : "hover:border-navy-500/80"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Bot className="h-5 w-5 text-blue-300" />
                      <div>
                        <div className="text-sm font-semibold text-white">1. AI Writing Pattern Report</div>
                        <div className="text-[11px] text-navy-400">Sentence, line &amp; paragraph heuristic audit</div>
                      </div>
                    </div>
                    <span className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${aiBandCls(ai.band)}`}>{ai.band}</span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <div className="font-mono text-3xl font-bold text-white">{ai.overall_score}%</div>
                    <div className="text-xs text-navy-300">
                      {ai.flagged_sentences_count} / {ai.total_sentences} lines flagged · {ai.metrics.ai_phrase_hits} cliché hit(s)
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={(e) => { e.stopPropagation(); exportAiPdf(); }}
                      className="sx-btn-primary text-xs py-1.5"
                    >
                      <Download className="h-3.5 w-3.5" /> Download AI Report PDF
                    </button>
                  </div>
                </div>

                {/* Plagiarism Report Card */}
                <div
                  onClick={() => setActiveTab("plag")}
                  className={`sx-card p-5 cursor-pointer transition space-y-3 ${
                    activeTab === "plag" ? "border-blue-400/70 bg-navy-800/70" : "hover:border-navy-500/80"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileSearch className="h-5 w-5 text-emerald-300" />
                      <div>
                        <div className="text-sm font-semibold text-white">2. Plagiarism / Similarity Report</div>
                        <div className="text-[11px] text-navy-400">{plag.corpus_sources_checked} real source(s) checked + self-check</div>
                      </div>
                    </div>
                    <span className="rounded border border-navy-600/60 bg-navy-900 px-2 py-0.5 font-mono text-[10px] text-navy-200">
                      {plag.matched_sources.length} source(s)
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <div className="font-mono text-3xl font-bold text-white">{plag.overall_similarity_pct}%</div>
                    <div className="text-xs text-navy-300">
                      Exact/Dup: {plag.exact_match_pct}% · Paraphrase: {plag.paraphrase_pct}%
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={(e) => { e.stopPropagation(); exportPlagPdf(); }}
                      className="sx-btn-primary text-xs py-1.5"
                    >
                      <Download className="h-3.5 w-3.5" /> Download Plag Report PDF
                    </button>
                  </div>
                </div>
              </div>

              {/* SEPARATE DETAILED AI REPORT */}
              {activeTab === "ai" && (
                <div className="space-y-5">
                  <div className="sx-card p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-white">AI Highlighted Document View (Every Sentence &amp; Paragraph)</h2>
                      <div className="flex gap-2 text-[10px]">
                        <span className="rounded border border-rose-400/40 bg-rose-950/50 px-2 py-0.5 text-rose-200">Elevated (&ge;65%)</span>
                        <span className="rounded border border-amber-400/40 bg-amber-950/40 px-2 py-0.5 text-amber-200">Moderate (35–64%)</span>
                        <span className="rounded border border-emerald-400/30 bg-emerald-950/40 px-2 py-0.5 text-emerald-200">Low (&lt;35%)</span>
                      </div>
                    </div>
                    <div className="max-h-80 overflow-y-auto rounded-lg bg-navy-950/75 border border-navy-600/40 p-4 space-y-3 text-xs leading-relaxed">
                      {ai.paragraphs.map((p: any) => {
                        const psents = ai.sentences.filter((s: any) => s.paragraph_no === p.paragraph_no);
                        return (
                          <p key={p.paragraph_no} className="text-navy-100">
                            <span className="font-mono text-[10px] text-navy-400 mr-2">[P{p.paragraph_no} · {p.score}%]</span>
                            {psents.map((s: any) => (
                              <span
                                key={s.line_no}
                                title={`Line ${s.line_no}: ${s.score}% (${s.band}) — ${s.triggers.join("; ")}`}
                                className={`mr-1 rounded px-0.5 ${aiHighlightBg(s.score)}`}
                              >
                                {s.text}
                              </span>
                            ))}
                          </p>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-navy-400">{ai.methodology_note}</p>
                  </div>

                  <div className="sx-card p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-white">Paragraph-by-Paragraph AI Breakdown ({ai.paragraphs.length})</h3>
                    <div className="overflow-x-auto">
                      <table className="sx-table">
                        <thead><tr><th>Para</th><th>Score</th><th>Band</th><th>Burstiness CV</th><th>TTR</th><th>Excerpt</th><th>Key Triggers</th></tr></thead>
                        <tbody>
                          {ai.paragraphs.map((p: any) => (
                            <tr key={p.paragraph_no}>
                              <td className="font-mono text-navy-400">P{p.paragraph_no}</td>
                              <td className="font-mono font-semibold text-white">{p.score}%</td>
                              <td><span className={`rounded border px-1.5 py-0.5 text-[10px] ${aiBandCls(p.band)}`}>{p.band}</span></td>
                              <td className="font-mono">{p.burstiness_cv}</td>
                              <td className="font-mono">{p.ttr}</td>
                              <td className="max-w-xs text-navy-200">{p.excerpt}</td>
                              <td className="text-[11px] text-navy-300 max-w-xs">{(p.reasons || []).join("; ")}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="sx-card p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-white">Sentence / Line-by-Line AI Audit ({visibleAiSentences.length})</h3>
                      <div className="flex gap-1.5 text-xs">
                        {(["all", "flagged", "elevated"] as const).map((f) => (
                          <button key={f} onClick={() => setAiFilter(f)} className={`rounded px-2.5 py-1 capitalize ${aiFilter === f ? "bg-blue-600/30 text-white border border-blue-400/40" : "bg-navy-900 text-navy-300 border border-transparent"}`}>{f}</button>
                        ))}
                      </div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="sx-table">
                        <thead><tr><th>Line / Para</th><th>Score</th><th>Band</th><th>Sentence</th><th>Trigger Signals</th></tr></thead>
                        <tbody>
                          {visibleAiSentences.map((s: any) => (
                            <tr key={s.line_no}>
                              <td className="font-mono text-navy-400 whitespace-nowrap">L{s.line_no} · P{s.paragraph_no}</td>
                              <td className="font-mono font-semibold text-white">{s.score}%</td>
                              <td><span className={`rounded border px-1.5 py-0.5 text-[10px] ${aiBandCls(s.band)}`}>{s.band}</span></td>
                              <td className="text-navy-100 max-w-md">{s.text}</td>
                              <td className="text-[11px] text-navy-300 max-w-xs">{(s.triggers || []).join("; ")}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* SEPARATE DETAILED PLAGIARISM / SIMILARITY REPORT */}
              {activeTab === "plag" && (
                <div className="space-y-5">
                  <div className="sx-card p-5 space-y-3">
                    <h2 className="text-sm font-semibold text-white">Matched Sources Summary ({plag.matched_sources.length})</h2>
                    {plag.matched_sources.length === 0 ? (
                      <p className="text-xs text-emerald-300">No sentence matched any checked OpenAlex / Crossref / Europe PMC abstract or supplied source text.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="sx-table">
                          <thead><tr><th>ID</th><th>Source Title</th><th>Origin</th><th>DOI</th><th>Match %</th><th>Lines</th><th>Link</th></tr></thead>
                          <tbody>
                            {plag.matched_sources.map((src: any) => (
                              <tr key={src.source_id}>
                                <td className="font-mono font-bold text-rose-300">{src.source_id}</td>
                                <td className="font-medium text-white max-w-sm">{src.title}</td>
                                <td className="text-navy-300">{src.origin}</td>
                                <td className="font-mono text-[11px]">{src.doi || "—"}</td>
                                <td className="font-mono font-semibold text-rose-200">{src.similarity_pct}%</td>
                                <td className="font-mono">{src.matched_sentences}</td>
                                <td>
                                  {src.url ? (
                                    <a href={src.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-300 hover:underline">
                                      Open <ExternalLink className="h-3 w-3" />
                                    </a>
                                  ) : "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <p className="text-[11px] text-navy-400">{plag.scope_note}</p>
                  </div>

                  <div className="sx-card p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-white">Similarity Highlighted Document View</h2>
                      <div className="flex gap-2 text-[10px]">
                        <span className="rounded border border-rose-400/40 bg-rose-950/50 px-2 py-0.5 text-rose-200">Exact / Internal Duplicate</span>
                        <span className="rounded border border-blue-400/40 bg-blue-950/45 px-2 py-0.5 text-blue-200">Close Paraphrase</span>
                      </div>
                    </div>
                    <div className="max-h-80 overflow-y-auto rounded-lg bg-navy-950/75 border border-navy-600/40 p-4 space-y-3 text-xs leading-relaxed">
                      {plag.paragraphs.map((p: any) => {
                        const psents = plag.sentences.filter((s: any) => s.paragraph_no === p.paragraph_no);
                        return (
                          <p key={p.paragraph_no} className="text-navy-100">
                            <span className="font-mono text-[10px] text-navy-400 mr-2">[P{p.paragraph_no} · {p.similarity_pct}%]</span>
                            {psents.map((s: any) => (
                              <span
                                key={s.line_no}
                                title={`Line ${s.line_no}: ${s.similarity_pct}% (${s.match_type})${s.matched_source_label ? ` — ${s.matched_source_label}` : ""}`}
                                className={`mr-1 rounded px-0.5 ${plagHighlightBg(s.match_type)}`}
                              >
                                {s.text}
                                {s.matched_source_id && (
                                  <sup className="ml-0.5 font-mono text-[9px] text-rose-300">[{s.matched_source_id}]</sup>
                                )}
                              </span>
                            ))}
                          </p>
                        );
                      })}
                    </div>
                  </div>

                  <div className="sx-card p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-white">Paragraph-by-Paragraph Similarity ({plag.paragraphs.length})</h3>
                    <div className="overflow-x-auto">
                      <table className="sx-table">
                        <thead><tr><th>Para</th><th>Match %</th><th>Sources</th><th>Status</th><th>Excerpt</th></tr></thead>
                        <tbody>
                          {plag.paragraphs.map((p: any) => (
                            <tr key={p.paragraph_no}>
                              <td className="font-mono text-navy-400">P{p.paragraph_no}</td>
                              <td className="font-mono font-semibold text-white">{p.similarity_pct}%</td>
                              <td className="font-mono text-[11px] text-rose-300">{(p.matched_source_ids || []).join(", ") || "—"}</td>
                              <td>{p.status}</td>
                              <td className="max-w-sm text-navy-200">{p.excerpt}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="sx-card p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-white">Sentence / Line-by-Line Similarity Audit ({visiblePlagSentences.length})</h3>
                      <div className="flex gap-1.5 text-xs">
                        {(["all", "matched"] as const).map((f) => (
                          <button key={f} onClick={() => setPlagFilter(f)} className={`rounded px-2.5 py-1 capitalize ${plagFilter === f ? "bg-blue-600/30 text-white border border-blue-400/40" : "bg-navy-900 text-navy-300 border border-transparent"}`}>{f}</button>
                        ))}
                      </div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="sx-table">
                        <thead><tr><th>Line / Para</th><th>Match %</th><th>Type</th><th>Source</th><th>Sentence</th><th>Shared / Note</th></tr></thead>
                        <tbody>
                          {visiblePlagSentences.map((s: any) => (
                            <tr key={s.line_no}>
                              <td className="font-mono text-navy-400 whitespace-nowrap">L{s.line_no} · P{s.paragraph_no}</td>
                              <td className="font-mono font-semibold text-white">{s.similarity_pct}%</td>
                              <td className="whitespace-nowrap">{s.match_type}</td>
                              <td className="font-mono text-[11px] text-rose-300 whitespace-nowrap">{s.matched_source_id || "—"}</td>
                              <td className="text-navy-100 max-w-md">{s.text}</td>
                              <td className="text-[11px] text-navy-300 max-w-xs">{s.shared_phrase || "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </SubscriptionGate>
    </DashboardShell>
  );
}
