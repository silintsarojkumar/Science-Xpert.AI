"use client";

import React, { useEffect, useState } from "react";
import {
  BookmarkCheck,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { SubscriptionGate } from "@/components/SubscriptionGate";
import { apiFetch, downloadBlob } from "@/lib/api";

const CITATION_STYLES = [
  "Vancouver",
  "APA 7th Edition",
  "Harvard",
  "ACS",
  "RSC",
  "IEEE",
  "Nature",
  "MDPI",
  "Custom Style",
];

function statusBadge(st?: string) {
  if (st === "verified_crossref") return { label: "Crossref Verified", cls: "border-emerald-400/35 bg-emerald-950/50 text-emerald-200" };
  if (st === "live_index") return { label: "Live Index", cls: "border-blue-400/35 bg-blue-950/50 text-blue-200" };
  if (st === "unverified") return { label: "Unverified", cls: "border-amber-400/35 bg-amber-950/50 text-amber-200" };
  return { label: "Manual", cls: "border-navy-600/60 bg-navy-900 text-navy-200" };
}

export default function ReferenceXpertPage() {
  // Uploaded PDF / DOCX Analysis State
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [style, setStyle] = useState("Vancouver");
  const [collectRelated, setCollectRelated] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [autoCiting, setAutoCiting] = useState(false);
  const [citedResult, setCitedResult] = useState<any>(null);
  const [analysis, setAnalysis] = useState<any>(null);
  const [tableItems, setTableItems] = useState<any[]>([]);
  const [relatedPapers, setRelatedPapers] = useState<any[]>([]);

  // Existing Library & Manual DOI Lookup State
  const [refs, setRefs] = useState<any[]>([]);
  const [doi, setDoi] = useState("");
  const [formatted, setFormatted] = useState<any[]>([]);
  const [form, setForm] = useState({
    title: "",
    authors: "",
    year: "",
    journal: "",
    volume: "",
    issue: "",
    pages: "",
    doi: "",
    verification_status: "manual",
  });
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const load = () => apiFetch<any[]>("/modules/references").then(setRefs).catch(() => {});
  useEffect(() => { load(); }, []);

  const flash = (ok: string, error = "") => {
    setMsg(ok);
    setErr(error);
  };

  const analyzeUploadedFile = async () => {
    if (!uploadFile) {
      flash("", "Select a PDF, DOCX (Word), or TXT file first.");
      return;
    }
    setAnalyzing(true);
    flash("", "");
    const fd = new FormData();
    fd.append("file", uploadFile);
    fd.append("style", style);
    fd.append("collect_related", String(collectRelated));
    try {
      const res = await apiFetch<any>("/modules/references/analyze-file", {
        method: "POST",
        body: fd,
      });
      setAnalysis(res);
      setTableItems(res.extracted_references || []);
      setRelatedPapers(res.related_papers || []);
      flash(
        `Analyzed "${res.filename}" — found ${res.doi_count} DOI(s), ${(res.extracted_references || []).length} extracted reference(s), and ${(res.related_papers || []).length} related live paper(s).`
      );
    } catch (e: any) {
      flash("", e.message);
    } finally {
      setAnalyzing(false);
    }
  };

  const runAutoCiteManuscript = async () => {
    if (!uploadFile) {
      flash("", "Upload your Word (.docx) or PDF manuscript file first.");
      return;
    }
    setAutoCiting(true);
    flash("", "");
    const fd = new FormData();
    fd.append("file", uploadFile);
    fd.append("style", style);
    fd.append("max_papers", "20");
    try {
      const res = await apiFetch<any>("/modules/references/auto-cite-manuscript", {
        method: "POST",
        body: fd,
      });
      setCitedResult(res);
      flash(
        `Collected ${res.total_collected_valid} valid paper(s) and cited ${res.cited_count} unique reference(s) across ${res.paragraphs_cited} paragraph(s) in ${res.style} style.`
      );
    } catch (e: any) {
      flash("", e.message);
    } finally {
      setAutoCiting(false);
    }
  };

  const downloadCitedDocx = () => {
    if (!citedResult) return;
    downloadBlob(
      "/modules/references/export-cited-docx",
      "cited-manuscript-with-references.docx",
      {
        method: "POST",
        body: JSON.stringify({
          title: citedResult.detected_title || citedResult.filename || "Cited Manuscript",
          style: citedResult.style || style,
          cited_manuscript: citedResult.cited_manuscript || "",
          cited_table: citedResult.cited_references_table || [],
        }),
      }
    );
  };

  const reformatTableItems = async (nextStyle: string) => {
    setStyle(nextStyle);
    if (!tableItems.length) return;
    try {
      const res = await apiFetch<any>("/review-writing/references/format", {
        method: "POST",
        body: JSON.stringify({
          style: nextStyle,
          papers: tableItems.map((it) => ({
            title: it.title || "Untitled",
            doi: it.doi || "",
            authors: Array.isArray(it.authors) ? it.authors : [],
            journal: it.journal || "",
            publisher: it.publisher || "",
            year: it.year || null,
            url: it.url || "",
            is_sample: false,
          })),
        }),
      });
      const cits: any[] = res.citations || [];
      setTableItems((prev) =>
        prev.map((item, idx) => ({
          ...item,
          formatted_citation: cits[idx]?.citation || item.formatted_citation,
        }))
      );
      flash(`Re-formatted ${tableItems.length} reference(s) in ${nextStyle} style.`);
    } catch (e: any) {
      flash("", e.message);
    }
  };

  const saveSingleToLibrary = async (item: any) => {
    try {
      await apiFetch("/modules/references", {
        method: "POST",
        body: JSON.stringify({
          title: item.title || "Untitled",
          authors: Array.isArray(item.authors) ? item.authors : [],
          year: item.year ? Number(item.year) : null,
          journal: item.journal || "",
          volume: item.volume || "",
          issue: item.issue || "",
          pages: item.pages || "",
          doi: item.doi || "",
          url: item.url || "",
          publisher: item.publisher || "",
          collection_name: analysis?.filename?.slice(0, 80) || "ReferenceXpert",
          verification_status:
            item.verification_status === "verified_crossref" ? "verified_crossref" : "unverified",
        }),
      });
      flash(`Saved "${(item.title || "").slice(0, 50)}" to library.`);
      load();
    } catch (e: any) {
      flash("", e.message);
    }
  };

  const saveAllTableToLibrary = async () => {
    if (!tableItems.length) return;
    let count = 0;
    for (const item of tableItems.slice(0, 40)) {
      try {
        await apiFetch("/modules/references", {
          method: "POST",
          body: JSON.stringify({
            title: item.title || "Untitled",
            authors: Array.isArray(item.authors) ? item.authors : [],
            year: item.year ? Number(item.year) : null,
            journal: item.journal || "",
            volume: item.volume || "",
            issue: item.issue || "",
            pages: item.pages || "",
            doi: item.doi || "",
            url: item.url || "",
            publisher: item.publisher || "",
            collection_name: analysis?.filename?.slice(0, 80) || "ReferenceXpert",
            verification_status:
              item.verification_status === "verified_crossref" ? "verified_crossref" : "unverified",
          }),
        });
        count++;
      } catch {
        // skip
      }
    }
    flash(`Saved ${count} reference(s) to your library.`);
    load();
  };

  const exportFile = (fmt: "docx" | "pdf", items: any[], exportTitle: string) => {
    if (!items.length) {
      flash("", "No references available to export.");
      return;
    }
    downloadBlob(
      "/modules/references/export",
      `referencexpert-${fmt === "docx" ? "references.docx" : "table.pdf"}`,
      {
        method: "POST",
        body: JSON.stringify({
          title: exportTitle,
          style,
          format: fmt,
          items,
        }),
      }
    );
  };

  const exportBibliographyPdf = (items: any[], exportTitle: string) => {
    if (!items.length) return;
    downloadBlob("/modules/documents/export/pdf", "referencexpert-bibliography.pdf", {
      method: "POST",
      body: JSON.stringify({
        title: `${exportTitle} — References (${style})`,
        subtitle: `Science Xpert.AI · ReferenceXpert · ${items.length} entries`,
        sections: [
          {
            heading: `Formatted Bibliography (${style})`,
            content: items.map((c: any, i: number) => c.formatted_citation || `[${i + 1}] ${c.citation || c.title}`).join("\n\n"),
          },
        ],
      }),
    });
  };

  const lookupDoi = async () => {
    flash("", "");
    try {
      const res = await apiFetch<any>("/modules/references/lookup-doi", { method: "POST", body: JSON.stringify({ doi }) });
      if (res.verified && res.metadata) {
        const m = res.metadata;
        setForm({
          title: m.title || "",
          authors: (m.authors || []).join("; "),
          year: m.year ? String(m.year) : "",
          journal: m.journal || "",
          volume: m.volume || "",
          issue: m.issue || "",
          pages: m.pages || "",
          doi: m.doi || doi,
          verification_status: "verified_crossref",
        });
        flash("Verified metadata retrieved from Crossref API.");
      } else {
        flash("", res.message || "DOI verification incomplete.");
        setForm((f) => ({ ...f, doi, verification_status: "unverified" }));
      }
    } catch (e: any) {
      flash("", e.message);
    }
  };

  const addRef = async (e: React.FormEvent) => {
    e.preventDefault();
    flash("", "");
    await apiFetch("/modules/references", {
      method: "POST",
      body: JSON.stringify({
        ...form,
        authors: form.authors.split(";").map((s) => s.trim()).filter(Boolean),
        year: form.year ? Number(form.year) : null,
      }),
    });
    flash("Reference saved to library.");
    setForm({ title: "", authors: "", year: "", journal: "", volume: "", issue: "", pages: "", doi: "", verification_status: "manual" });
    load();
  };

  const buildBibliography = async () => {
    const internalStyle =
      style.startsWith("APA") || style === "Custom Style"
        ? "APA"
        : style === "Harvard"
        ? "Harvard"
        : style === "IEEE" || style === "ACS"
        ? "IEEE"
        : "Vancouver";
    const res = await apiFetch<any>("/modules/references/format", {
      method: "POST",
      body: JSON.stringify({ style: internalStyle }),
    });
    setFormatted(res.citations || []);
    flash(`Formatted ${res.citations?.length || 0} saved library reference(s) in ${style} style.`);
  };

  return (
    <DashboardShell featureSlug="reference-xpert">
      <SubscriptionGate>
        <div className="space-y-6">
          <div className="border-b border-navy-600/30 pb-4">
            <h1 className="text-2xl font-semibold tracking-tight text-white flex items-center gap-2">
              <BookmarkCheck className="h-6 w-6 text-blue-300" /> ReferenceXpert
            </h1>
            <p className="mt-1 text-sm text-navy-300">
              Upload a PDF or Word (.docx) manuscript with your preferred reference style — auto-extracts references, collects related live papers, generates a structured table, and exports to Word (.docx) &amp; PDF.
            </p>
          </div>

          {msg && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-4 py-2 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" /> {msg}
            </div>
          )}
          {err && <div className="rounded-lg border border-amber-500/35 bg-amber-950/40 px-4 py-2 text-xs text-amber-200">{err}</div>}

          {/* PDF / DOCX UPLOAD + REFERENCE STYLE STUDIO */}
          <div className="sx-card-3d p-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <label className="sx-label">Upload PDF or Word (.docx) File</label>
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-navy-500/70 bg-navy-950/60 px-4 py-5 text-center text-xs hover:border-blue-400 transition">
                  <Upload className="h-6 w-6 text-blue-300 mb-1.5" />
                  <span className="font-medium text-white">
                    {uploadFile ? `${uploadFile.name} (${(uploadFile.size / 1024).toFixed(1)} KB)` : "Choose PDF, DOCX (Word), or TXT file"}
                  </span>
                  <span className="mt-1 text-[10px] text-navy-400">
                    Extracts DOIs + References section + in-text citations (max 20 MB; for legacy .doc save as .docx/.pdf)
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.docx,.doc,.txt,.md"
                    className="hidden"
                    onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>

              <div className="space-y-3 flex flex-col justify-between">
                <div>
                  <label className="sx-label">Reference Style</label>
                  <select className="sx-input text-xs" value={style} onChange={(e) => reformatTableItems(e.target.value)}>
                    {CITATION_STYLES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                  <label className="mt-3 flex items-center gap-2 text-xs text-navy-200 cursor-pointer">
                    <input type="checkbox" checked={collectRelated} onChange={(e) => setCollectRelated(e.target.checked)} />
                    Also collect related papers online (OpenAlex, Crossref, Europe PMC)
                  </label>
                </div>

                <div className="space-y-2">
                  <button disabled={autoCiting || analyzing} onClick={runAutoCiteManuscript} className="sx-btn-primary w-full text-xs py-2.5">
                    {autoCiting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    {autoCiting ? "Collecting & Citing Manuscript..." : "Collect Valid Papers & Cite Manuscript"}
                  </button>
                  <button disabled={analyzing || autoCiting} onClick={analyzeUploadedFile} className="sx-btn-navy w-full text-xs py-2">
                    {analyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                    {analyzing ? "Extracting Existing Refs..." : "Extract Existing Refs from File"}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* AUTO-CITED MANUSCRIPT + SEPARATE CITED REFERENCES TABLE */}
          {citedResult && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                <div className="sx-card p-3"><div className="text-navy-400">Valid Papers Found</div><div className="mt-1 font-mono text-xl font-semibold text-white">{citedResult.total_collected_valid}</div></div>
                <div className="sx-card p-3"><div className="text-navy-400">Unique Refs Cited</div><div className="mt-1 font-mono text-xl font-semibold text-emerald-300">{citedResult.cited_count}</div></div>
                <div className="sx-card p-3"><div className="text-navy-400">Paragraphs Cited</div><div className="mt-1 font-mono text-xl font-semibold text-blue-300">{citedResult.paragraphs_cited} / {citedResult.paragraphs_total}</div></div>
                <div className="sx-card p-3"><div className="text-navy-400">Reference Style</div><div className="mt-1 font-mono text-sm font-semibold text-white truncate">{citedResult.style}</div></div>
              </div>

              <div className="sx-card p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-white">Cited Manuscript ({citedResult.style}) — {citedResult.filename}</h2>
                    <p className="text-[11px] text-navy-400 mt-0.5">Search queries used: {(citedResult.queries_used || []).join(" · ")}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(citedResult.cited_manuscript || "");
                        flash("Cited manuscript copied.");
                      }}
                      className="sx-btn-navy text-xs py-1.5"
                    >
                      <Copy className="h-3.5 w-3.5" /> Copy text
                    </button>
                    <button onClick={downloadCitedDocx} className="sx-btn-primary text-xs py-1.5">
                      <Download className="h-3.5 w-3.5" /> Download Manuscript (.docx + Table)
                    </button>
                  </div>
                </div>
                <textarea
                  rows={14}
                  className="sx-input text-xs leading-relaxed font-sans"
                  value={citedResult.cited_manuscript || ""}
                  onChange={(e) => setCitedResult({ ...citedResult, cited_manuscript: e.target.value })}
                />
                <p className="text-[11px] text-navy-400">{citedResult.disclaimer}</p>
              </div>

              <div className="sx-card p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      Cited References Table ({(citedResult.cited_references_table || []).length})
                    </h2>
                    <p className="text-[11px] text-navy-400">
                      Only the real papers actually cited inside your manuscript — with Paper Title, DOI, Journal / Publisher, Year &amp; Download Link.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={async () => {
                        let added = 0;
                        for (const item of citedResult.cited_references_table || []) {
                          try {
                            await apiFetch("/modules/references", {
                              method: "POST",
                              body: JSON.stringify({
                                title: item.title,
                                authors: item.authors || [],
                                year: item.year || null,
                                journal: item.journal || "",
                                publisher: item.publisher || "",
                                doi: item.doi || "",
                                url: item.download_link || "",
                                collection_name: citedResult.filename?.slice(0, 80) || "Auto-Cited",
                                verification_status: item.verification_status === "verified_crossref" ? "verified_crossref" : "manual",
                              }),
                            });
                            added++;
                          } catch {
                            // skip
                          }
                        }
                        flash(`Saved ${added} cited reference(s) to your library.`);
                        load();
                      }}
                      className="sx-btn-navy text-xs py-1.5"
                    >
                      <BookmarkCheck className="h-3.5 w-3.5" /> Save all to library
                    </button>
                    <button
                      onClick={() => exportFile("docx", citedResult.cited_references_table || [], `${citedResult.detected_title || "Manuscript"} — Cited References Table`)}
                      className="sx-btn-navy text-xs py-1.5"
                    >
                      <Download className="h-3.5 w-3.5" /> Table (.docx)
                    </button>
                    <button
                      onClick={() => exportFile("pdf", citedResult.cited_references_table || [], `${citedResult.detected_title || "Manuscript"} — Cited References Table`)}
                      className="sx-btn-navy text-xs py-1.5"
                    >
                      <Download className="h-3.5 w-3.5" /> Table (.pdf)
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto border-t border-navy-600/30">
                  <table className="sx-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Paper Title</th>
                        <th>DOI</th>
                        <th>Journal Name / Publisher</th>
                        <th>Year</th>
                        <th>Download Link</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(citedResult.cited_references_table || []).length === 0 ? (
                        <tr><td colSpan={6} className="py-6 text-center text-navy-400">No strong keyword matches were cited automatically. Try uploading a more detailed manuscript or check internet connectivity.</td></tr>
                      ) : (citedResult.cited_references_table || []).map((row: any) => (
                        <tr key={row.number}>
                          <td className="font-mono text-navy-400">{row.number}</td>
                          <td className="font-medium text-white max-w-sm">
                            {row.title}
                            <div className="text-[10px] text-navy-400 mt-0.5">{row.source} · cited {row.times_cited_in_text}×</div>
                          </td>
                          <td className="font-mono text-[11px]">
                            {row.doi ? (
                              <a href={`https://doi.org/${row.doi}`} target="_blank" rel="noreferrer" className="text-blue-300 hover:underline">
                                {row.doi}
                              </a>
                            ) : "—"}
                          </td>
                          <td className="text-navy-200 max-w-[200px]">{row.journal_publisher || "—"}</td>
                          <td className="font-mono">{row.year || "—"}</td>
                          <td>
                            {row.download_link ? (
                              <a href={row.download_link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-emerald-300 hover:underline whitespace-nowrap">
                                Open / Download <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ANALYSIS RESULTS: METRICS + EXTRACTED TABLE + FORMATTED REFS + EXPORTS */}
          {analysis && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs">
                <div className="sx-card p-3"><div className="text-navy-400">DOIs Found</div><div className="mt-1 font-mono text-xl font-semibold text-white">{analysis.doi_count}</div></div>
                <div className="sx-card p-3"><div className="text-navy-400">Extracted Refs</div><div className="mt-1 font-mono text-xl font-semibold text-blue-300">{tableItems.length}</div></div>
                <div className="sx-card p-3"><div className="text-navy-400">Crossref Verified</div><div className="mt-1 font-mono text-xl font-semibold text-emerald-300">{analysis.verified_count}</div></div>
                <div className="sx-card p-3"><div className="text-navy-400">Related Papers</div><div className="mt-1 font-mono text-xl font-semibold text-white">{relatedPapers.length}</div></div>
                <div className="sx-card p-3"><div className="text-navy-400">In-text Cites</div><div className="mt-1 font-mono text-xl font-semibold text-amber-300">{analysis.in_text_numeric_citations + analysis.in_text_author_year_citations}</div></div>
              </div>

              <div className="sx-card p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      Extracted References Table ({tableItems.length}) — {analysis.filename}
                    </h2>
                    <p className="text-[11px] text-navy-400 mt-0.5">Detected title: {analysis.detected_title} · Style: {style}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={saveAllTableToLibrary} className="sx-btn-navy text-xs py-1.5"><BookmarkCheck className="h-3.5 w-3.5" /> Save all</button>
                    <button onClick={() => exportFile("docx", tableItems, analysis.detected_title || analysis.filename)} className="sx-btn-primary text-xs py-1.5"><Download className="h-3.5 w-3.5" /> Word (.docx)</button>
                    <button onClick={() => exportFile("pdf", tableItems, analysis.detected_title || analysis.filename)} className="sx-btn-navy text-xs py-1.5"><Download className="h-3.5 w-3.5" /> Table PDF</button>
                    <button onClick={() => exportBibliographyPdf(tableItems, analysis.detected_title || analysis.filename)} className="sx-btn-navy text-xs py-1.5"><Download className="h-3.5 w-3.5" /> Bibliography PDF</button>
                  </div>
                </div>

                <div className="overflow-x-auto border-t border-navy-600/30">
                  <table className="sx-table">
                    <thead>
                      <tr><th>#</th><th>Paper Title</th><th>Authors</th><th>Year</th><th>Journal</th><th>DOI</th><th>Status</th><th>Action</th></tr>
                    </thead>
                    <tbody>
                      {tableItems.length === 0 ? (
                        <tr><td colSpan={8} className="py-6 text-center text-navy-400">No DOIs or bibliography entries detected in this file. Add papers from Related Papers below or lookup DOIs manually.</td></tr>
                      ) : tableItems.map((item, i) => {
                        const badge = statusBadge(item.verification_status);
                        return (
                          <tr key={i}>
                            <td className="font-mono text-navy-400">{i + 1}</td>
                            <td className="font-medium text-white max-w-xs">
                              {item.title}
                              <div className="text-[10px] text-navy-400 mt-0.5">{item.source_type}</div>
                            </td>
                            <td className="text-navy-300 max-w-[160px]">{Array.isArray(item.authors) && item.authors.length ? item.authors.slice(0, 3).join(", ") : "—"}</td>
                            <td className="font-mono">{item.year || "—"}</td>
                            <td className="text-navy-300 max-w-[150px]">{item.journal || "—"}</td>
                            <td className="font-mono text-[11px]">
                              {item.doi ? (
                                <a href={`https://doi.org/${item.doi}`} target="_blank" rel="noreferrer" className="text-blue-300 hover:underline inline-flex items-center gap-0.5">
                                  {item.doi} <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              ) : "—"}
                            </td>
                            <td><span className={`rounded border px-1.5 py-0.5 text-[10px] whitespace-nowrap ${badge.cls}`}>{badge.label}</span></td>
                            <td className="whitespace-nowrap">
                              <button onClick={() => saveSingleToLibrary(item)} className="text-[11px] text-blue-300 hover:underline mr-2">Save</button>
                              <button onClick={() => setTableItems((prev) => prev.filter((_, idx) => idx !== i))} className="text-rose-400 hover:text-rose-300"><Trash2 className="h-3.5 w-3.5 inline" /></button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {tableItems.length > 0 && (
                  <div className="rounded-xl border border-blue-400/25 bg-navy-950/75 p-4 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-blue-200">Uploaded File References ({style})</span>
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(tableItems.map((it) => it.formatted_citation || it.title).join("\n"));
                          flash("Copied formatted references.");
                        }}
                        className="sx-btn-navy px-2.5 py-1 text-[11px]"
                      >
                        <Copy className="h-3 w-3" /> Copy all
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {tableItems.map((it, idx) => (
                        <p key={idx} className="text-navy-100 leading-relaxed">{it.formatted_citation || it.title}</p>
                      ))}
                    </div>
                  </div>
                )}

                <p className="text-[11px] text-navy-400">{analysis.disclaimer}</p>
              </div>

              {relatedPapers.length > 0 && (
                <div className="sx-card p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-white">Related Papers Collected from Uploaded File Topic ({relatedPapers.length})</h2>
                      <p className="text-[11px] text-navy-400">Live hits from OpenAlex, Crossref &amp; Europe PMC matching your uploaded file&apos;s title/keywords.</p>
                    </div>
                    <button
                      onClick={() => {
                        setTableItems((prev) => [...prev, ...relatedPapers]);
                        flash(`Added ${relatedPapers.length} related paper(s) into the main reference table above.`);
                      }}
                      className="sx-btn-navy text-xs py-1.5"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add all to table
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="sx-table">
                      <thead><tr><th>#</th><th>Title</th><th>Source</th><th>Year</th><th>DOI</th><th>Action</th></tr></thead>
                      <tbody>
                        {relatedPapers.map((p, i) => (
                          <tr key={i}>
                            <td className="font-mono text-navy-400">{i + 1}</td>
                            <td className="font-medium text-white max-w-sm">{p.title}<div className="text-[10px] text-navy-400">{p.journal}</div></td>
                            <td className="text-navy-300">{p.source_type}</td>
                            <td className="font-mono">{p.year || "—"}</td>
                            <td className="font-mono text-[11px]">{p.doi ? <a href={`https://doi.org/${p.doi}`} target="_blank" rel="noreferrer" className="text-blue-300 hover:underline">{p.doi}</a> : "—"}</td>
                            <td className="whitespace-nowrap">
                              <button onClick={() => { setTableItems((prev) => [...prev, p]); flash("Added to table above."); }} className="text-[11px] text-emerald-300 hover:underline mr-2">+ Table</button>
                              <button onClick={() => saveSingleToLibrary(p)} className="text-[11px] text-blue-300 hover:underline">Save</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* MANUAL CROSSREF DOI LOOKUP & ADD */}
          <div className="sx-card p-5 flex flex-col sm:flex-row gap-3">
            <input className="sx-input flex-1 text-xs" placeholder="Enter DOI manually (e.g. 10.1016/j.ijpharm.2020.119500)" value={doi} onChange={(e) => setDoi(e.target.value)} />
            <button onClick={lookupDoi} className="sx-btn-primary text-xs shrink-0"><Search className="h-4 w-4" /> Lookup DOI (Crossref)</button>
          </div>

          <form onSubmit={addRef} className="sx-card p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2"><Plus className="h-4 w-4 text-blue-300" /> Add / Confirm Reference Manually</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <input required className="sx-input lg:col-span-2 text-xs" placeholder="Article / Book Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
              <input className="sx-input text-xs" placeholder="Year" type="number" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} />
              <input className="sx-input lg:col-span-2 text-xs" placeholder="Authors (semicolon-separated: Hansen, C.M.; Smith, J.)" value={form.authors} onChange={(e) => setForm({ ...form, authors: e.target.value })} />
              <input className="sx-input text-xs" placeholder="Journal / Publisher" value={form.journal} onChange={(e) => setForm({ ...form, journal: e.target.value })} />
              <input className="sx-input text-xs" placeholder="Volume" value={form.volume} onChange={(e) => setForm({ ...form, volume: e.target.value })} />
              <input className="sx-input text-xs" placeholder="Issue" value={form.issue} onChange={(e) => setForm({ ...form, issue: e.target.value })} />
              <input className="sx-input text-xs" placeholder="Pages" value={form.pages} onChange={(e) => setForm({ ...form, pages: e.target.value })} />
            </div>
            <button type="submit" className="sx-btn-primary text-xs">Save Reference</button>
          </form>

          {/* SAVED DB LIBRARY + EXPORTS */}
          <div className="sx-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-white">Saved Reference Library ({refs.length})</h2>
              <div className="flex flex-wrap gap-2">
                <select className="sx-input w-40 py-1.5 text-xs" value={style} onChange={(e) => setStyle(e.target.value)}>
                  {CITATION_STYLES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <button onClick={buildBibliography} className="sx-btn-primary text-xs">Format Library</button>
                <button onClick={() => exportFile("docx", refs, "ReferenceXpert Saved Library")} className="sx-btn-navy text-xs"><Download className="h-3.5 w-3.5" /> Word</button>
                <button onClick={() => exportFile("pdf", refs, "ReferenceXpert Saved Library")} className="sx-btn-navy text-xs"><Download className="h-3.5 w-3.5" /> PDF</button>
              </div>
            </div>
            {refs.length === 0 ? (
              <p className="text-xs text-navy-400">Your saved library is empty. Upload a PDF/DOCX above or add references manually.</p>
            ) : (
              <div className="space-y-2">
                {refs.map((r) => {
                  const badge = statusBadge(r.verification_status);
                  return (
                    <div key={r.id} className="flex items-start justify-between gap-3 rounded-xl bg-navy-900/70 p-3 border border-navy-600/40 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-white">{r.title}</div>
                        <div className="text-navy-300">{(r.authors || []).join(", ")} ({r.year || "n.d."}) • {r.journal}</div>
                        <span className={`inline-block rounded border px-1.5 py-0.5 mt-1 text-[10px] ${badge.cls}`}>{badge.label}</span>
                      </div>
                      <button onClick={async () => { await apiFetch(`/modules/references/${r.id}`, { method: "DELETE" }); load(); }} className="text-rose-400 hover:text-rose-300 p-1"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  );
                })}
              </div>
            )}
            {formatted.length > 0 && (
              <div className="rounded-xl border border-blue-400/35 bg-navy-950/80 p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-blue-200">Formatted Bibliography ({style})</span>
                  <button onClick={() => navigator.clipboard.writeText(formatted.map((c, i) => `[${i + 1}] ${c.citation}`).join("\n"))} className="sx-btn-navy px-2 py-1 text-[10px]"><Copy className="h-3 w-3" /> Copy All</button>
                </div>
                {formatted.map((c, i) => (
                  <p key={c.id} className="text-navy-100 leading-relaxed">{style === "IEEE" || style === "Vancouver" || style === "Nature" || style === "MDPI" ? `[${i + 1}] ` : ""}{c.citation}</p>
                ))}
              </div>
            )}
          </div>
        </div>
      </SubscriptionGate>
    </DashboardShell>
  );
}
