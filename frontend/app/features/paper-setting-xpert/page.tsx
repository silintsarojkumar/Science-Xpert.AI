"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Download,
  FileText,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { SubscriptionGate } from "@/components/SubscriptionGate";
import { apiFetch, downloadBlob } from "@/lib/api";

interface QuestionItem {
  id: number;
  type: "MCQ" | "Short Answer" | "Long Answer" | "Numerical";
  difficulty: "Easy" | "Medium" | "Hard";
  marks: number;
  prompt: string;
  answer_key: string;
}

function statusStyle(status: string) {
  if (status === "Applied") return "border-blue-400/40 bg-blue-950/50 text-blue-200";
  if (status === "Compliant") return "border-emerald-400/40 bg-emerald-950/50 text-emerald-200";
  return "border-amber-400/40 bg-amber-950/45 text-amber-200";
}

export default function PaperSettingXpertPage() {
  const [mode, setMode] = useState<"journal" | "exam">("journal");

  // Journal Guideline Formatter State
  const [manuscriptFile, setManuscriptFile] = useState<File | null>(null);
  const [guidelinesFile, setGuidelinesFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  // Preserved Exam Question Paper Builder State
  const [meta, setMeta] = useState({ subject: "Pharmaceutical Analysis", course: "B.Pharm / M.Pharm", topic: "UV Spectroscopy & HSP", target_marks: 25 });
  const [questions, setQuestions] = useState<QuestionItem[]>([
    { id: 1, type: "MCQ", difficulty: "Easy", marks: 2, prompt: "Which ICH guideline governs analytical method validation?", answer_key: "ICH Q2(R2)" },
    { id: 2, type: "Numerical", difficulty: "Medium", marks: 5, prompt: "Calculate V1 needed to prepare 50 mL of 20 µg/mL solution from a 1000 µg/mL stock.", answer_key: "Using C1V1 = C2V2: V1 = (20 × 50) / 1000 = 1.0 mL stock + ~49.0 mL diluent." },
  ]);
  const totalMarks = questions.reduce((sum, q) => sum + Number(q.marks || 0), 0);

  const runFormatting = async () => {
    if (!manuscriptFile) {
      setErr("Upload your Manuscript Word (.docx) file on the left.");
      return;
    }
    if (!guidelinesFile) {
      setErr("Upload the Journal Guidelines PDF file on the right.");
      return;
    }
    setBusy(true);
    setMsg("");
    setErr("");
    const fd = new FormData();
    fd.append("manuscript_file", manuscriptFile);
    fd.append("guidelines_file", guidelinesFile);
    try {
      const res = await apiFetch<any>("/paper-setting/format", {
        method: "POST",
        body: fd,
      });
      setResult(res);
      setMsg(
        `Read 100% of ${res.guideline_summary.pages_read}/${res.guideline_summary.total_pages} guideline page(s) and audited ${res.trust_report.total_guidelines} rule(s) (${res.trust_report.applied_count} applied, ${res.trust_report.compliant_count} compliant, ${res.trust_report.needs_review_count} flagged for author review).`
      );
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const downloadFormattedDocx = () => {
    if (!result) return;
    downloadBlob("/paper-setting/export-docx", "journal-formatted-manuscript.docx", {
      method: "POST",
      body: JSON.stringify({
        title: result.manuscript_summary.detected_title || result.manuscript_summary.filename,
        formatted_paragraphs: result.formatted_paragraphs,
        applied_settings: result.applied_settings,
      }),
    });
  };

  const downloadTrustReport = (fmt: "pdf" | "docx") => {
    if (!result) return;
    downloadBlob(
      fmt === "pdf" ? "/paper-setting/export-trust-pdf" : "/paper-setting/export-trust-docx",
      `paper-setting-trust-report.${fmt}`,
      {
        method: "POST",
        body: JSON.stringify({
          manuscript_filename: result.manuscript_summary.filename,
          guidelines_filename: result.guideline_summary.filename,
          guideline_summary: result.guideline_summary,
          trust_report: result.trust_report,
        }),
      }
    );
  };

  const exportExamPaper = (includeAnswers: boolean) =>
    downloadBlob("/modules/documents/export/pdf", includeAnswers ? "answer-key.pdf" : "question-paper.pdf", {
      method: "POST",
      body: JSON.stringify({
        title: `${meta.subject} — ${includeAnswers ? "Answer Key" : "Question Paper"}`,
        subtitle: `Course: ${meta.course} | Topic: ${meta.topic} | Total Marks: ${totalMarks}`,
        sections: questions.map((q, idx) => ({
          heading: `Q${idx + 1}. [${q.type} | ${q.difficulty} | ${q.marks} Marks]`,
          content: includeAnswers ? `${q.prompt}\n\nAnswer / Solution:\n${q.answer_key}` : q.prompt,
        })),
      }),
    });

  const saveExamPaper = async () => {
    await apiFetch("/modules/documents", {
      method: "POST",
      body: JSON.stringify({
        module_name: "paper-setting-xpert",
        title: `${meta.subject} (${totalMarks} Marks)`,
        doc_type: "paper_set",
        content_json: { meta, questions },
      }),
    });
    setMsg("Question paper saved to database.");
  };

  return (
    <DashboardShell featureSlug="paper-setting-xpert">
      <SubscriptionGate>
        <div className="space-y-6">
          <div className="border-b border-navy-600/30 pb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-white flex items-center gap-2">
                <ClipboardList className="h-6 w-6 text-blue-300" /> PaperSettingXpert
              </h1>
              <p className="mt-1 text-sm text-navy-300">
                Upload your Word manuscript and journal guidelines PDF — reads 100% of every page, formats your manuscript into a compliant Word (.docx), and generates a guideline-by-guideline proof Trust Report.
              </p>
            </div>
            <div className="flex gap-1.5 rounded-lg bg-navy-900 p-1 border border-navy-700/60 text-xs">
              <button onClick={() => setMode("journal")} className={`rounded-md px-3 py-1.5 font-medium ${mode === "journal" ? "bg-blue-600/30 text-white border border-blue-400/40" : "text-navy-300 hover:text-white"}`}>
                Journal Formatter
              </button>
              <button onClick={() => setMode("exam")} className={`rounded-md px-3 py-1.5 font-medium ${mode === "exam" ? "bg-blue-600/30 text-white border border-blue-400/40" : "text-navy-300 hover:text-white"}`}>
                Question Paper Builder
              </button>
            </div>
          </div>

          {msg && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-4 py-2 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" /> {msg}
            </div>
          )}
          {err && <div className="rounded-lg border border-rose-500/35 bg-rose-950/40 px-4 py-2 text-xs text-rose-200">{err}</div>}

          {mode === "journal" && (
            <div className="space-y-6">
              {/* TWO SIDE-BY-SIDE UPLOAD SECTIONS */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                {/* LEFT: Manuscript Word File Upload */}
                <div className="sx-card-3d p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <FileText className="h-5 w-5 text-blue-300" />
                      <h2 className="text-sm font-semibold text-white">1. Upload Manuscript (Word File)</h2>
                    </div>
                    <span className="text-[10px] font-mono text-navy-400">.docx · max 25 MB</span>
                  </div>
                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-navy-500/70 bg-navy-950/60 px-4 py-7 text-center text-xs hover:border-blue-400 transition">
                    <Upload className="h-6 w-6 text-blue-300 mb-2" />
                    <span className="font-medium text-white">
                      {manuscriptFile ? `${manuscriptFile.name} (${(manuscriptFile.size / 1024).toFixed(1)} KB)` : "Choose your Manuscript (.docx / .pdf)"}
                    </span>
                    <span className="mt-1 text-[10px] text-navy-400">
                      For legacy .doc files, save as .docx in Word before uploading
                    </span>
                    <input
                      type="file"
                      accept=".docx,.doc,.pdf,.txt,.md"
                      className="hidden"
                      onChange={(e) => setManuscriptFile(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>

                {/* RIGHT: Journal Guidelines PDF Upload */}
                <div className="sx-card-3d p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <ClipboardCheck className="h-5 w-5 text-emerald-300" />
                      <h2 className="text-sm font-semibold text-white">2. Upload Journal Guidelines (PDF)</h2>
                    </div>
                    <span className="text-[10px] font-mono text-navy-400">Reads 100% pages</span>
                  </div>
                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-navy-500/70 bg-navy-950/60 px-4 py-7 text-center text-xs hover:border-emerald-400 transition">
                    <Upload className="h-6 w-6 text-emerald-300 mb-2" />
                    <span className="font-medium text-white">
                      {guidelinesFile ? `${guidelinesFile.name} (${(guidelinesFile.size / 1024).toFixed(1)} KB)` : "Choose Journal Author Guidelines PDF"}
                    </span>
                    <span className="mt-1 text-[10px] text-navy-400">
                      Extracts fonts, sizes, margins, spacing, word limits, required sections, citations &amp; figure rules
                    </span>
                    <input
                      type="file"
                      accept=".pdf,.docx,.txt,.md"
                      className="hidden"
                      onChange={(e) => setGuidelinesFile(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3">
                <button disabled={busy} onClick={runFormatting} className="sx-btn-primary text-sm px-6 py-2.5">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  {busy ? "Reading 100% Guidelines & Formatting Manuscript..." : "Format Manuscript to Journal Guidelines & Generate Proof Report"}
                </button>
              </div>

              {/* RESULTS: FORMATTED MANUSCRIPT + DOWNLOAD + PROOF TRUST REPORT */}
              {result && (
                <div className="space-y-6">
                  {/* Metrics Strip */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs">
                    <div className="sx-card p-3">
                      <div className="text-navy-400">Guideline Pages Read</div>
                      <div className="mt-1 font-mono text-xl font-semibold text-emerald-300">
                        {result.guideline_summary.pages_read}/{result.guideline_summary.total_pages}
                      </div>
                      <div className="text-[10px] text-emerald-400">100% text read</div>
                    </div>
                    <div className="sx-card p-3">
                      <div className="text-navy-400">Rules Audited</div>
                      <div className="mt-1 font-mono text-xl font-semibold text-white">{result.trust_report.total_guidelines}</div>
                    </div>
                    <div className="sx-card p-3">
                      <div className="text-navy-400">Applied in DOCX</div>
                      <div className="mt-1 font-mono text-xl font-semibold text-blue-300">{result.trust_report.applied_count}</div>
                    </div>
                    <div className="sx-card p-3">
                      <div className="text-navy-400">Already Compliant</div>
                      <div className="mt-1 font-mono text-xl font-semibold text-emerald-300">{result.trust_report.compliant_count}</div>
                    </div>
                    <div className="sx-card p-3">
                      <div className="text-navy-400">Needs Author Review</div>
                      <div className="mt-1 font-mono text-xl font-semibold text-amber-300">{result.trust_report.needs_review_count}</div>
                    </div>
                  </div>

                  {/* Formatted Manuscript Download & Applied Layout Summary */}
                  <div className="sx-card p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-semibold text-white">Formatted Manuscript Ready — Word (.docx)</h2>
                        <p className="text-xs text-navy-300 mt-0.5">
                          Font: <strong className="text-white">{result.applied_settings.font_family}</strong> ·{" "}
                          Size: <strong className="text-white">{result.applied_settings.font_size_pt} pt</strong> ·{" "}
                          Spacing: <strong className="text-white">{result.applied_settings.line_spacing}</strong> ·{" "}
                          Margins: <strong className="text-white">{result.applied_settings.margins_in} in</strong> ·{" "}
                          Page: <strong className="text-white">{result.applied_settings.page_size}</strong> ·{" "}
                          Align: <strong className="text-white">{result.applied_settings.alignment}</strong>
                          {result.applied_settings.page_numbers ? " · Page Numbers ON" : ""}
                          {result.applied_settings.line_numbers ? " · Line Numbers ON" : ""}
                        </p>
                      </div>
                      <button onClick={downloadFormattedDocx} className="sx-btn-primary text-xs py-2">
                        <Download className="h-4 w-4" /> Download Formatted Manuscript (.docx)
                      </button>
                    </div>

                    <div className="max-h-72 overflow-y-auto rounded-xl border border-navy-600/40 bg-navy-950/75 p-4 space-y-2 text-xs leading-relaxed">
                      <div className="text-center font-bold text-sm text-white mb-2">{result.manuscript_summary.detected_title}</div>
                      {(result.formatted_paragraphs || []).map((p: any, idx: number) => (
                        <div
                          key={idx}
                          className={
                            p.type === "heading"
                              ? "font-semibold text-blue-200 pt-2"
                              : p.type === "placeholder"
                              ? "italic text-amber-300 bg-amber-950/30 border border-amber-500/30 rounded px-2.5 py-1"
                              : "text-navy-100"
                          }
                        >
                          {p.text}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Guideline-by-Guideline PROOF TRUST REPORT */}
                  <div className="sx-card p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-semibold text-white">Guideline Compliance Trust Report (With Verbatim Proof)</h2>
                        <p className="text-[11px] text-navy-400 mt-0.5">
                          Every single guideline detected across {result.guideline_summary.pages_read} PDF page(s) with exact source quote and proof of how it was applied to the manuscript.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button onClick={() => downloadTrustReport("pdf")} className="sx-btn-primary text-xs py-1.5">
                          <Download className="h-3.5 w-3.5" /> Download Trust Report (.pdf)
                        </button>
                        <button onClick={() => downloadTrustReport("docx")} className="sx-btn-navy text-xs py-1.5">
                          <Download className="h-3.5 w-3.5" /> Trust Report (.docx)
                        </button>
                      </div>
                    </div>

                    <div className="overflow-x-auto border-t border-navy-600/30">
                      <table className="sx-table">
                        <thead>
                          <tr>
                            <th>#</th>
                            <th>Category</th>
                            <th>Journal Guideline Rule</th>
                            <th>Source Quote &amp; Page Proof (PDF)</th>
                            <th>Applied Change / Manuscript Proof</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(result.trust_report.rows || []).map((row: any) => (
                            <tr key={row.no}>
                              <td className="font-mono text-navy-400">{row.no}</td>
                              <td className="whitespace-nowrap text-navy-300">{row.category}</td>
                              <td className="font-medium text-white max-w-[200px]">{row.rule}</td>
                              <td className="text-[11px] text-navy-200 max-w-xs">{row.source_proof}</td>
                              <td className="text-[11px] text-navy-100 max-w-xs">{row.manuscript_proof}</td>
                              <td className="whitespace-nowrap">
                                <span className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${statusStyle(row.status)}`}>
                                  {row.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <p className="text-[11px] text-navy-400">{result.trust_report.disclaimer}</p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Preserved Question Paper Builder Mode */}
          {mode === "exam" && (
            <div className="space-y-5">
              <div className="flex flex-wrap gap-2 justify-end">
                <button onClick={saveExamPaper} className="sx-btn-navy text-xs"><Save className="h-4 w-4" /> Save</button>
                <button onClick={() => exportExamPaper(false)} className="sx-btn-primary text-xs"><Download className="h-4 w-4" /> Paper PDF</button>
                <button onClick={() => exportExamPaper(true)} className="sx-btn-navy text-xs"><Download className="h-4 w-4" /> Answer Key PDF</button>
              </div>
              <div className="sx-card p-5 grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div><label className="sx-label">Subject</label><input className="sx-input text-xs" value={meta.subject} onChange={(e) => setMeta({ ...meta, subject: e.target.value })} /></div>
                <div><label className="sx-label">Course</label><input className="sx-input text-xs" value={meta.course} onChange={(e) => setMeta({ ...meta, course: e.target.value })} /></div>
                <div><label className="sx-label">Topic</label><input className="sx-input text-xs" value={meta.topic} onChange={(e) => setMeta({ ...meta, topic: e.target.value })} /></div>
                <div>
                  <label className="sx-label">Marks Check</label>
                  <div className="rounded-xl bg-navy-950/70 border border-blue-400/40 px-3 py-2 text-sm font-bold text-blue-300">
                    Total: {totalMarks} / {meta.target_marks} Marks
                  </div>
                </div>
              </div>
              <div className="space-y-3">
                {questions.map((q, idx) => (
                  <div key={q.id} className="sx-card p-4 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-blue-300 text-sm">Q{idx + 1}</span>
                      <select className="sx-input w-36 py-1 text-xs" value={q.type} onChange={(e) => { const c = [...questions]; c[idx].type = e.target.value as any; setQuestions(c); }}>
                        <option>MCQ</option><option>Short Answer</option><option>Long Answer</option><option>Numerical</option>
                      </select>
                      <select className="sx-input w-28 py-1 text-xs" value={q.difficulty} onChange={(e) => { const c = [...questions]; c[idx].difficulty = e.target.value as any; setQuestions(c); }}>
                        <option>Easy</option><option>Medium</option><option>Hard</option>
                      </select>
                      <input type="number" min={1} className="sx-input w-20 py-1 text-xs" value={q.marks} onChange={(e) => { const c = [...questions]; c[idx].marks = Number(e.target.value); setQuestions(c); }} />
                      <span className="text-xs text-navy-300">marks</span>
                      <button onClick={() => setQuestions(questions.filter((_, i) => i !== idx))} className="ml-auto text-rose-400"><Trash2 className="h-4 w-4" /></button>
                    </div>
                    <textarea rows={2} className="sx-input text-xs" placeholder="Question prompt..." value={q.prompt} onChange={(e) => { const c = [...questions]; c[idx].prompt = e.target.value; setQuestions(c); }} />
                    <textarea rows={2} className="sx-input text-xs" placeholder="Verified answer key / worked formula solution..." value={q.answer_key} onChange={(e) => { const c = [...questions]; c[idx].answer_key = e.target.value; setQuestions(c); }} />
                  </div>
                ))}
                <button onClick={() => setQuestions([...questions, { id: Date.now(), type: "Short Answer", difficulty: "Medium", marks: 5, prompt: "", answer_key: "" }])} className="sx-btn-navy text-xs">
                  <Plus className="h-4 w-4" /> Add Question
                </button>
              </div>
            </div>
          )}
        </div>
      </SubscriptionGate>
    </DashboardShell>
  );
}
