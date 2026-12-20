"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Home,
  ListChecks,
  Loader2,
  Mic,
  Plus,
  Quote,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { SubscriptionGate } from "@/components/SubscriptionGate";
import { useShree } from "@/contexts/ShreeContext";
import { apiFetch, downloadBlob, formatDateTime } from "@/lib/api";

type StageId = "home" | "collector" | "toc" | "manuscript" | "references" | "trust";

interface PaperRow {
  title: string;
  doi?: string;
  authors: string[];
  journal?: string;
  publisher?: string;
  year?: number | null;
  source?: string;
  sources_found?: string[];
  url?: string;
  abstract?: string;
  is_sample?: boolean;
  decision?: "pending" | "selected" | "excluded";
  pdf_filename?: string;
  page_count?: number;
  metadata_source?: string;
}

interface SourceFileItem {
  filename: string;
  file_type: string;
  unit_count: number;
  unit_label: string;
  word_count: number;
  char_count: number;
  dois_found: string[];
  doi_count: number;
  preview: string;
  extracted_text: string;
}

export interface AcademicWritingStudioProps {
  moduleSlug: string;
  moduleName: string;
  docType: "research" | "book_chapter" | "thesis";
  subtitle: string;
  placeholderTitle: string;
  defaultWordLimit: number;
  defaultPages: number;
  wordPresets: number[];
  pagePresets: number[];
  defaultToc: string[];
  sectionLibrary: string[];
  integrityNotice?: string;
}

const STAGES: { id: StageId; label: string; icon: any }[] = [
  { id: "home", label: "Dashboard", icon: Home },
  { id: "collector", label: "Paper Collector", icon: BookOpen },
  { id: "toc", label: "TOC Generator", icon: ListChecks },
  { id: "manuscript", label: "Manuscript Writer", icon: FileText },
  { id: "references", label: "Reference Manager", icon: Quote },
  { id: "trust", label: "Trust Report", icon: ClipboardCheck },
];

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

const DEFAULT_SOURCES = [
  { code: "G", name: "Google Scholar", status: "connector_required", note: "Add SerpAPI key in Admin → AI & API keys", count: null, unique_count: 0, search_url: "https://scholar.google.com/" },
  { code: "P", name: "PubMed", status: "idle", note: "Live NCBI E-utilities", count: null, unique_count: 0, search_url: "https://pubmed.ncbi.nlm.nih.gov/" },
  { code: "S", name: "ScienceDirect", status: "connector_required", note: "Add Elsevier key in Admin → AI & API keys", count: null, unique_count: 0, search_url: "https://www.sciencedirect.com/" },
  { code: "S", name: "Scopus", status: "connector_required", note: "Add Elsevier key in Admin → AI & API keys", count: null, unique_count: 0, search_url: "https://www.scopus.com/" },
  { code: "W", name: "Web of Science", status: "connector_required", note: "Add Clarivate key in Admin → AI & API keys", count: null, unique_count: 0, search_url: "https://www.webofscience.com/" },
  { code: "C", name: "Crossref", status: "idle", note: "Live metadata API", count: null, unique_count: 0, search_url: "https://search.crossref.org/" },
  { code: "O", name: "OpenAlex", status: "idle", note: "Live open index", count: null, unique_count: 0, search_url: "https://openalex.org/" },
  { code: "E", name: "Europe PMC", status: "idle", note: "Live biomedical index", count: null, unique_count: 0, search_url: "https://europepmc.org/" },
];

const HIGHLIGHT_STYLES: Record<string, string> = {
  yellow: "bg-amber-500/20 text-amber-200 border-amber-400/35",
  blue: "bg-blue-500/20 text-blue-200 border-blue-400/35",
  green: "bg-emerald-500/20 text-emerald-200 border-emerald-400/35",
  pink: "bg-pink-500/20 text-pink-200 border-pink-400/35",
  purple: "bg-purple-500/20 text-purple-200 border-purple-400/35",
};

export function AcademicWritingStudio({
  moduleSlug,
  moduleName,
  docType,
  subtitle,
  placeholderTitle,
  defaultWordLimit,
  defaultPages,
  wordPresets,
  pagePresets,
  defaultToc,
  sectionLibrary,
  integrityNotice,
}: AcademicWritingStudioProps) {
  const { effectiveVoiceEnabled, setContextData } = useShree();
  const [stage, setStage] = useState<StageId>("home");
  const [projectId, setProjectId] = useState<number | null>(null);
  const [savedProjects, setSavedProjects] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  // Core Project State
  const [title, setTitle] = useState("");
  const [wordLimit, setWordLimit] = useState<number>(defaultWordLimit);
  const [pageCount, setPageCount] = useState<number>(defaultPages);
  const [sourceFiles, setSourceFiles] = useState<SourceFileItem[]>([]);
  const [sourceUploading, setSourceUploading] = useState(false);
  const [expandedFile, setExpandedFile] = useState<string | null>(null);

  // Paper Collector State
  const [sources, setSources] = useState<any[]>(DEFAULT_SOURCES);
  const [papers, setPapers] = useState<PaperRow[]>([]);
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [pdfUploading, setPdfUploading] = useState(false);
  const [manualPaper, setManualPaper] = useState({ title: "", doi: "", authors: "", journal: "", year: "" });

  // TOC Generator State
  const [toc, setToc] = useState<string[]>(defaultToc);
  const [tocApproved, setTocApproved] = useState(false);
  const [tocMode, setTocMode] = useState("");
  const [tocNote, setTocNote] = useState("");
  const [manualHeading, setManualHeading] = useState("");

  // Manuscript Writer State
  const [manuscript, setManuscript] = useState("");
  const [manuscriptNote, setManuscriptNote] = useState("");
  const [figures, setFigures] = useState<string[]>([]);
  const [tables, setTables] = useState<string[]>([]);
  const [newCaption, setNewCaption] = useState("");

  // Reference Manager State
  const [refStyle, setRefStyle] = useState("Vancouver");
  const [refExtractRes, setRefExtractRes] = useState<any>(null);
  const [formattedRefs, setFormattedRefs] = useState<any>(null);

  // Trust Report State
  const [trustRes, setTrustRes] = useState<any>(null);

  const selectedPapers = papers.filter((p) => p.decision === "selected");
  const activePapers = selectedPapers.length > 0 ? selectedPapers : papers;
  const combinedSourceContext = sourceFiles
    .map((f) => `--- ${f.file_type}: ${f.filename} ---\n${f.extracted_text}`)
    .join("\n\n")
    .slice(0, 14000);
  const currentWordCount = manuscript.trim() ? manuscript.trim().split(/\s+/).length : 0;
  const estPagesWritten = currentWordCount ? Math.max(1, (currentWordCount / 320)).toFixed(1) : "0";

  const flash = (ok: string, error = "") => {
    setMsg(ok);
    setErr(error);
  };

  const loadSaved = () =>
    apiFetch<any[]>(`/modules/documents/${moduleSlug}`)
      .then(setSavedProjects)
      .catch(() => {});

  useEffect(() => {
    loadSaved();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moduleSlug]);

  useEffect(() => {
    setContextData({
      module: moduleSlug,
      title,
      stage,
      word_limit: wordLimit,
      page_count: pageCount,
      uploaded_files: sourceFiles.length,
      collected_papers: papers.length,
    });
  }, [moduleSlug, title, stage, wordLimit, pageCount, sourceFiles.length, papers.length, setContextData]);

  const saveProject = async (quiet = false) => {
    if (!title.trim()) {
      if (!quiet) flash("", "Enter a title on the Dashboard first.");
      return;
    }
    const payload = {
      module_name: moduleSlug,
      title: title.trim(),
      doc_type: docType,
      content_json: {
        title: title.trim(),
        wordLimit,
        pageCount,
        sourceFiles,
        papers,
        toc,
        tocApproved,
        manuscript,
        figures,
        tables,
        refStyle,
      },
    };
    try {
      if (projectId) {
        await apiFetch(`/modules/documents/${projectId}`, { method: "PUT", body: JSON.stringify(payload) });
      } else {
        const res = await apiFetch<any>("/modules/documents", { method: "POST", body: JSON.stringify(payload) });
        setProjectId(res.id);
      }
      if (!quiet) flash(`${moduleName} project saved to database.`);
      loadSaved();
    } catch (e: any) {
      if (!quiet) flash("", e.message);
    }
  };

  const openSavedProject = (doc: any) => {
    const c = doc.content_json || {};
    setProjectId(doc.id);
    setTitle(c.title || doc.title || "");
    if (c.wordLimit) setWordLimit(Number(c.wordLimit));
    if (c.pageCount) setPageCount(Number(c.pageCount));
    setSourceFiles(Array.isArray(c.sourceFiles) ? c.sourceFiles : []);
    setPapers(Array.isArray(c.papers) ? c.papers : []);
    setToc(Array.isArray(c.toc) && c.toc.length ? c.toc : defaultToc);
    setTocApproved(Boolean(c.tocApproved));
    setManuscript(c.manuscript || "");
    setFigures(Array.isArray(c.figures) ? c.figures : []);
    setTables(Array.isArray(c.tables) ? c.tables : []);
    if (c.refStyle) setRefStyle(c.refStyle);
    flash(`Loaded "${doc.title}".`);
  };

  const voiceTitleInput = () => {
    if (!effectiveVoiceEnabled) {
      flash("", "Voice input is currently turned off (check header Voice button or Admin settings).");
      return;
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      flash("", "Speech recognition is not supported in this browser (try Chrome or Edge).");
      return;
    }
    const rec = new SR();
    rec.lang = "en-IN";
    rec.onresult = (e: any) => setTitle(e.results[0][0].transcript);
    rec.start();
    flash("Listening for your project title...");
  };

  const handleDashboardSourceUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setSourceUploading(true);
    flash("", "");
    const fd = new FormData();
    Array.from(fileList).forEach((f) => fd.append("files", f));
    try {
      const res = await apiFetch<any>("/review-writing/source-files/extract", {
        method: "POST",
        body: fd,
      });
      const added: SourceFileItem[] = res.files || [];
      if (added.length > 0) {
        setSourceFiles((prev) => [...added, ...prev]);
      }
      const warn = (res.errors || []).length ? ` Warnings: ${(res.errors || []).join(" · ")}` : "";
      flash(`Uploaded & extracted ${added.length} source file(s). They will be used automatically in TOC, Manuscript & Trust Report.${warn}`);
    } catch (e: any) {
      flash("", e.message);
    } finally {
      setSourceUploading(false);
    }
  };

  const collectLivePapers = async (qOverride?: string) => {
    const q = (qOverride ?? title).trim();
    if (!q) {
      flash("", "Please enter a title or search keywords first.");
      return;
    }
    setBusy(true);
    flash("", "");
    try {
      const res = await apiFetch<any>("/review-writing/collect", {
        method: "POST",
        body: JSON.stringify({ title: q, limit_per_source: 8 }),
      });
      setSources(res.sources || DEFAULT_SOURCES);
      const next: PaperRow[] = (res.papers || []).map((p: any) => ({ ...p, decision: "pending" }));
      setPapers((prev) => {
        const manualKept = prev.filter((x) => x.source === "Uploaded PDF" || x.source === "Manual");
        return [...manualKept, ...next];
      });
      setSourceFilter("all");
      setStage("collector");
      if (next.length > 0) {
        const liveCount = (res.sources || []).filter((s: any) => s.status === "live" && (s.count ?? 0) > 0).length;
        flash(`Collected ${next.length} unique papers across ${liveCount} live index(es).`);
      } else {
        flash("", "No papers returned. Try broader keywords, upload PDFs manually, or load sample preview.");
      }
    } catch (e: any) {
      flash("", e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleManualPdfUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setPdfUploading(true);
    flash("", "");
    const fd = new FormData();
    Array.from(fileList).forEach((f) => fd.append("files", f));
    try {
      const res = await apiFetch<any>("/review-writing/papers/upload-pdf", {
        method: "POST",
        body: fd,
      });
      const added: PaperRow[] = (res.papers || []).map((p: any) => ({
        ...p,
        source: "Uploaded PDF",
        sources_found: ["Uploaded PDF"],
        decision: "selected",
      }));
      if (added.length > 0) {
        setPapers((prev) => [...added, ...prev]);
        setSourceFilter("all");
      }
      const warn = (res.errors || []).length ? ` Warnings: ${(res.errors || []).join(" · ")}` : "";
      flash(`Added ${added.length} uploaded PDF paper(s) to the list below.${warn}`);
    } catch (e: any) {
      flash("", e.message);
    } finally {
      setPdfUploading(false);
    }
  };

  const loadSample = async () => {
    try {
      const res = await apiFetch<any>("/review-writing/sample-papers");
      setPapers((res.papers || []).map((p: any) => ({ ...p, decision: "pending" })));
      flash("Loaded illustrative sample preview only — NOT live-retrieved or verified.");
    } catch (e: any) {
      flash("", e.message);
    }
  };

  const runTocGen = async () => {
    setBusy(true);
    flash("", "");
    try {
      const res = await apiFetch<any>("/review-writing/toc", {
        method: "POST",
        body: JSON.stringify({
          title: title || moduleName,
          papers: activePapers,
          doc_type: docType,
          word_limit: wordLimit || null,
          page_count: pageCount || null,
          source_context: combinedSourceContext,
        }),
      });
      if (Array.isArray(res.toc) && res.toc.length > 0) {
        setToc(res.toc);
        setTocApproved(false);
        setTocMode(res.mode || "");
        setTocNote(res.note || "");
        flash(`Table of Contents generated (${res.toc.length} sections).`);
      }
    } catch (e: any) {
      flash("", e.message);
    } finally {
      setBusy(false);
    }
  };

  const runManuscriptGen = async () => {
    setBusy(true);
    flash("", "");
    try {
      const res = await apiFetch<any>("/review-writing/manuscript", {
        method: "POST",
        body: JSON.stringify({
          title: title || moduleName,
          toc,
          papers: activePapers,
          doc_type: docType,
          word_limit: wordLimit || null,
          page_count: pageCount || null,
          source_context: combinedSourceContext,
        }),
      });
      setManuscript(res.manuscript);
      setManuscriptNote(res.note);
      flash(res.mode === "llm_draft" ? "Draft generated using your papers, uploaded files & length targets." : "Structured outline scaffold ready.");
    } catch (e: any) {
      flash("", e.message);
    } finally {
      setBusy(false);
    }
  };

  const runFormatRefs = async () => {
    if (!activePapers.length) {
      flash("", "Collect or upload papers first.");
      return;
    }
    try {
      const res = await apiFetch<any>("/review-writing/references/format", {
        method: "POST",
        body: JSON.stringify({ papers: activePapers, style: refStyle }),
      });
      setFormattedRefs(res);
      flash(`Formatted ${res.count} references in ${res.style} style.`);
    } catch (e: any) {
      flash("", e.message);
    }
  };

  const syncToReferenceXpert = async () => {
    if (!activePapers.length) {
      flash("", "No papers to sync.");
      return;
    }
    let added = 0;
    for (const p of activePapers.slice(0, 20)) {
      try {
        await apiFetch("/modules/references", {
          method: "POST",
          body: JSON.stringify({
            title: p.title,
            authors: p.authors || [],
            year: p.year || null,
            journal: p.journal || "",
            doi: p.doi || "",
            url: p.url || "",
            verification_status: p.is_sample ? "unverified" : "manual",
            collection_name: title.slice(0, 80) || moduleName,
          }),
        });
        added++;
      } catch {
        // skip
      }
    }
    flash(`Synced ${added} reference(s) to ReferenceXpert.`);
  };

  const runTrust = async () => {
    setBusy(true);
    flash("", "");
    try {
      const res = await apiFetch<any>("/review-writing/trust-audit", {
        method: "POST",
        body: JSON.stringify({
          manuscript,
          papers: activePapers,
          figures_count: figures.length,
          tables_count: tables.length,
          flowcharts_count: 0,
          source_context: combinedSourceContext,
        }),
      });
      setTrustRes(res);
      flash(`Audited ${res.paragraphs_audited} paragraph(s).`);
    } catch (e: any) {
      flash("", e.message);
    } finally {
      setBusy(false);
    }
  };

  const exportManuscript = (fmt: "pdf" | "docx") => {
    const refLines = (formattedRefs?.citations || []).map((c: any) => c.citation);
    downloadBlob(
      fmt === "pdf" ? "/review-writing/export/pdf" : "/review-writing/export/docx",
      `${moduleSlug}.${fmt}`,
      {
        method: "POST",
        body: JSON.stringify({
          title: title || moduleName,
          toc,
          manuscript,
          references: refLines,
          figures,
          tables,
        }),
      }
    );
  };

  const paperSources = (p: PaperRow): string[] =>
    Array.isArray(p.sources_found) && p.sources_found.length > 0
      ? p.sources_found
      : p.source
      ? [p.source]
      : ["Manual"];

  const collectorVisiblePapers = papers.filter((p) =>
    sourceFilter === "all" ? true : paperSources(p).includes(sourceFilter)
  );
  const availableSourceTags = Array.from(new Set(papers.flatMap((p) => paperSources(p))));

  return (
    <DashboardShell featureSlug={moduleSlug}>
      <SubscriptionGate>
        <div className="space-y-5">
          {/* Header */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-navy-600/30 pb-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-white">{moduleName}</h1>
              <p className="mt-1 text-sm text-navy-300">{subtitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-navy-800 px-3 py-1 text-[11px] text-navy-200">
                <span className={`h-1.5 w-1.5 rounded-full ${title ? "bg-emerald-400" : "bg-navy-400"}`} />
                {wordLimit.toLocaleString()} words · {pageCount} pages
              </span>
              <button onClick={() => saveProject(false)} className="sx-btn-navy text-xs py-1.5">
                <Save className="h-3.5 w-3.5" /> Save project
              </button>
            </div>
          </div>

          {/* 6-Stage Navigation Strip */}
          <nav className="flex flex-wrap gap-1.5 border-b border-navy-600/25 pb-3">
            {STAGES.map((st) => {
              const active = stage === st.id;
              return (
                <button
                  key={st.id}
                  onClick={() => { setStage(st.id); flash("", ""); }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "bg-navy-800 text-white border border-blue-400/40 shadow-3d-sm"
                      : "text-navy-300 hover:bg-navy-900 hover:text-white border border-transparent"
                  }`}
                >
                  <st.icon className={`h-3.5 w-3.5 ${active ? "text-blue-300" : "text-navy-400"}`} />
                  {st.label}
                </button>
              );
            })}
          </nav>

          {integrityNotice && (
            <div className="rounded-lg border border-amber-500/25 bg-amber-950/25 px-4 py-2 text-xs text-amber-200">
              <strong>Data Integrity:</strong> {integrityNotice}
            </div>
          )}
          {msg && <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-4 py-2 text-xs text-emerald-200">{msg}</div>}
          {err && <div className="rounded-lg border border-rose-500/30 bg-rose-950/40 px-4 py-2 text-xs text-rose-200">{err}</div>}

          {/* 1. DASHBOARD */}
          {stage === "home" && (
            <div className="space-y-6">
              <div className="sx-card-3d p-6 sm:p-8 space-y-5">
                <div className="text-center space-y-1.5">
                  <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-blue-300">
                    {moduleName} studio
                  </div>
                  <h2 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">
                    Configure your title, source files &amp; target length
                  </h2>
                </div>
                <div className="mx-auto flex max-w-3xl flex-wrap gap-2 rounded-xl border border-navy-500/50 bg-navy-950/80 p-2 sm:flex-nowrap">
                  <input
                    className="flex-1 bg-transparent px-3 py-2 text-sm text-white outline-none placeholder-navy-400"
                    placeholder={placeholderTitle}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && collectLivePapers()}
                  />
                  <button onClick={voiceTitleInput} className="sx-btn-navy text-xs py-2 shrink-0">
                    <Mic className="h-3.5 w-3.5 text-blue-300" /> Voice
                  </button>
                  <button disabled={busy} onClick={() => collectLivePapers()} className="sx-btn-primary text-xs py-2 shrink-0">
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    Collect Papers
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Upload DOCX / PDF / PPTX + Manual Word Limit / Page Count */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className="sx-card p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-white">Upload Source Files (DOCX, PDF, PPTX)</h3>
                      <p className="text-[11px] text-navy-300 mt-0.5">
                        Extracted text &amp; DOIs are automatically used in TOC, Manuscript &amp; Trust Report.
                      </p>
                    </div>
                    <span className="text-[10px] text-navy-400 shrink-0">Up to 10 files · 25 MB</span>
                  </div>

                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-navy-500/70 bg-navy-950/60 px-4 py-6 text-center text-xs hover:border-blue-400 transition">
                    {sourceUploading ? (
                      <Loader2 className="h-6 w-6 animate-spin text-blue-300 mb-2" />
                    ) : (
                      <Upload className="h-6 w-6 text-blue-300 mb-2" />
                    )}
                    <span className="font-medium text-white">
                      {sourceUploading ? "Extracting DOCX / PDF / PPTX..." : "Choose DOCX, PDF, or PPTX files"}
                    </span>
                    <span className="mt-1 text-[10px] text-navy-400">
                      Notes, experimental drafts, slides, chapters or datasets (for legacy .ppt, save as .pptx or .pdf)
                    </span>
                    <input
                      type="file"
                      accept=".pdf,.docx,.pptx,.ppt,.txt,.md"
                      multiple
                      disabled={sourceUploading}
                      className="hidden"
                      onChange={async (e) => {
                        await handleDashboardSourceUpload(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </label>

                  {sourceFiles.length > 0 && (
                    <div className="space-y-2">
                      {sourceFiles.map((f, i) => (
                        <div key={`${f.filename}-${i}`} className="rounded-lg border border-navy-600/40 bg-navy-950/60 p-3 text-xs space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="rounded bg-blue-600/25 px-1.5 py-0.5 font-mono text-[10px] text-blue-200 border border-blue-400/30">
                                  {f.file_type}
                                </span>
                                <span className="font-medium text-white truncate">{f.filename}</span>
                              </div>
                              <div className="mt-1 text-[11px] text-navy-400">
                                {f.word_count.toLocaleString()} words · {f.unit_count} {f.unit_label} · {f.doi_count} DOI(s)
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() => setExpandedFile(expandedFile === `${f.filename}-${i}` ? null : `${f.filename}-${i}`)}
                                className="text-[11px] text-blue-300 hover:underline px-1.5"
                              >
                                {expandedFile === `${f.filename}-${i}` ? "Hide" : "Preview"}
                              </button>
                              <button
                                onClick={() => setSourceFiles((prev) => prev.filter((_, idx) => idx !== i))}
                                className="p-1 text-navy-400 hover:text-rose-300"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          {expandedFile === `${f.filename}-${i}` && (
                            <p className="rounded bg-navy-900/90 p-2 text-[11px] text-navy-200 whitespace-pre-wrap max-h-28 overflow-y-auto">
                              {f.preview || "(No readable text extracted)"}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Manual Word Limit & Number of Pages */}
                <div className="sx-card p-5 space-y-5">
                  <div>
                    <h3 className="text-sm font-semibold text-white">Target Word Limit &amp; Number of Pages</h3>
                    <p className="text-[11px] text-navy-300 mt-0.5">
                      Manually set your target length — applied to both TOC depth and Manuscript Writer drafting.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <label className="sx-label mb-0">Word Limit (manual)</label>
                    <input
                      type="number"
                      min={200}
                      max={100000}
                      step={100}
                      className="sx-input font-mono text-sm"
                      value={wordLimit}
                      onChange={(e) => setWordLimit(Math.max(200, Number(e.target.value) || defaultWordLimit))}
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {wordPresets.map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => {
                            setWordLimit(w);
                            setPageCount(Math.max(1, Math.round(w / 320)));
                          }}
                          className={`rounded-md px-2.5 py-1 font-mono text-[11px] border ${
                            wordLimit === w ? "border-blue-400/60 bg-blue-600/25 text-white" : "border-navy-600/50 bg-navy-900 text-navy-300 hover:text-white"
                          }`}
                        >
                          {w.toLocaleString()} w
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-navy-600/25 pt-4">
                    <label className="sx-label mb-0">Number of Pages (manual)</label>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      className="sx-input font-mono text-sm"
                      value={pageCount}
                      onChange={(e) => setPageCount(Math.max(1, Number(e.target.value) || defaultPages))}
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {pagePresets.map((pg) => (
                        <button
                          key={pg}
                          type="button"
                          onClick={() => {
                            setPageCount(pg);
                            setWordLimit(pg * 320);
                          }}
                          className={`rounded-md px-2.5 py-1 font-mono text-[11px] border ${
                            pageCount === pg ? "border-blue-400/60 bg-blue-600/25 text-white" : "border-navy-600/50 bg-navy-900 text-navy-300 hover:text-white"
                          }`}
                        >
                          {pg} p
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-navy-400">
                      Preset buttons estimate ~320 words/page. You can also type any custom values independently.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 divide-y divide-navy-700/40 border-y border-navy-600/30 py-4 sm:grid-cols-4 sm:divide-y-0 sm:divide-x text-xs">
                <div className="py-2 sm:py-0 sm:pr-5"><div className="text-navy-300">Uploaded files</div><div className="mt-1 font-mono text-xl font-semibold text-white">{sourceFiles.length}</div></div>
                <div className="py-2 sm:py-0 sm:px-5"><div className="text-navy-300">Collected papers</div><div className="mt-1 font-mono text-xl font-semibold text-white">{papers.length}</div></div>
                <div className="py-2 sm:py-0 sm:px-5"><div className="text-navy-300">Target words</div><div className="mt-1 font-mono text-xl font-semibold text-blue-300">{wordLimit.toLocaleString()}</div></div>
                <div className="py-2 sm:py-0 sm:pl-5"><div className="text-navy-300">Target pages</div><div className="mt-1 font-mono text-xl font-semibold text-emerald-300">{pageCount}</div></div>
              </div>

              {savedProjects.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-medium text-white">Saved projects ({savedProjects.length})</h3>
                  <div className="divide-y divide-navy-700/40 border-t border-navy-600/30">
                    {savedProjects.map((d) => (
                      <div key={d.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                        <button onClick={() => openSavedProject(d)} className="text-left min-w-0 flex-1">
                          <div className="font-medium text-white hover:text-blue-300 truncate">{d.title}</div>
                          <div className="text-[11px] text-navy-400">Updated {formatDateTime(d.updated_at)}</div>
                        </button>
                        <button
                          onClick={async () => {
                            await apiFetch(`/modules/documents/${d.id}`, { method: "DELETE" });
                            if (projectId === d.id) setProjectId(null);
                            loadSaved();
                          }}
                          className="text-rose-400 hover:text-rose-300 p-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. PAPER COLLECTOR */}
          {stage === "collector" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[260px]">
                  <label className="sx-label">Search query / topic</label>
                  <input className="sx-input text-sm" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={placeholderTitle} />
                </div>
                <button disabled={busy} onClick={() => collectLivePapers()} className="sx-btn-primary text-xs py-2.5">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                  Auto collect live
                </button>
                <button onClick={loadSample} className="sx-btn-navy text-xs py-2.5">Load sample preview</button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {sources.map((s) => {
                  const isFiltered = sourceFilter === s.name;
                  const dotColor = s.status === "live" ? "bg-emerald-400" : s.status === "error" ? "bg-rose-400" : "bg-amber-400";
                  return (
                    <div
                      key={s.name}
                      onClick={() => setSourceFilter(isFiltered ? "all" : s.name)}
                      className={`sx-card flex cursor-pointer items-center gap-2.5 p-3 transition ${
                        isFiltered ? "border-blue-400/70 bg-navy-800/80" : "hover:border-navy-500/80"
                      }`}
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-navy-800 text-xs font-bold text-blue-300">{s.code}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
                          <span className="truncate">{s.name}</span>
                        </div>
                        <div className="text-[10px] text-navy-400 truncate">{s.note}</div>
                        {s.search_url && (
                          <a href={s.search_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="mt-0.5 inline-flex items-center gap-0.5 text-[10px] text-blue-300 hover:underline">
                            Search <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-sm font-semibold text-white">{s.count ?? "—"}</div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="sx-card p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-medium text-white">Upload PDF paper(s) manually</div>
                    <span className="text-[10px] text-navy-400">Up to 10 PDFs · 20 MB each</span>
                  </div>
                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-navy-500/70 bg-navy-950/60 px-4 py-5 text-center text-xs hover:border-blue-400 transition">
                    {pdfUploading ? <Loader2 className="h-5 w-5 animate-spin text-blue-300 mb-1.5" /> : <Upload className="h-5 w-5 text-blue-300 mb-1.5" />}
                    <span className="font-medium text-white">{pdfUploading ? "Extracting metadata & DOI..." : "Choose PDF file(s) to add to list below"}</span>
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      multiple
                      disabled={pdfUploading}
                      className="hidden"
                      onChange={async (e) => {
                        await handleManualPdfUpload(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>

                <div className="sx-card p-4 space-y-3">
                  <div className="text-xs font-medium text-white">Add a paper manually (metadata)</div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input className="sx-input text-xs sm:col-span-2" placeholder="Paper title" value={manualPaper.title} onChange={(e) => setManualPaper({ ...manualPaper, title: e.target.value })} />
                    <input className="sx-input text-xs font-mono" placeholder="DOI (optional)" value={manualPaper.doi} onChange={(e) => setManualPaper({ ...manualPaper, doi: e.target.value })} />
                    <input className="sx-input text-xs" placeholder="Journal" value={manualPaper.journal} onChange={(e) => setManualPaper({ ...manualPaper, journal: e.target.value })} />
                    <input className="sx-input text-xs" placeholder="Authors (comma separated)" value={manualPaper.authors} onChange={(e) => setManualPaper({ ...manualPaper, authors: e.target.value })} />
                    <div className="flex gap-2">
                      <input className="sx-input text-xs w-24 font-mono" placeholder="Year" value={manualPaper.year} onChange={(e) => setManualPaper({ ...manualPaper, year: e.target.value })} />
                      <button
                        onClick={() => {
                          if (!manualPaper.title.trim()) return;
                          setPapers((prev) => [
                            {
                              title: manualPaper.title.trim(),
                              doi: manualPaper.doi.trim(),
                              authors: manualPaper.authors ? manualPaper.authors.split(",").map((x) => x.trim()).filter(Boolean) : [],
                              journal: manualPaper.journal.trim(),
                              year: manualPaper.year ? Number(manualPaper.year) : null,
                              source: "Manual",
                              sources_found: ["Manual"],
                              url: manualPaper.doi ? `https://doi.org/${manualPaper.doi.trim()}` : "",
                              decision: "selected",
                            },
                            ...prev,
                          ]);
                          setManualPaper({ title: "", doi: "", authors: "", journal: "", year: "" });
                          flash("Manual paper added to list.");
                        }}
                        className="sx-btn-navy text-xs flex-1"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {papers.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-navy-400 mr-1">Filter:</span>
                  <button onClick={() => setSourceFilter("all")} className={`rounded-md px-2.5 py-1 ${sourceFilter === "all" ? "bg-blue-600/30 text-white border border-blue-400/40" : "bg-navy-900 text-navy-300 border border-transparent"}`}>
                    All ({papers.length})
                  </button>
                  {availableSourceTags.map((tag) => (
                    <button key={tag} onClick={() => setSourceFilter(tag)} className={`rounded-md px-2.5 py-1 ${sourceFilter === tag ? "bg-blue-600/30 text-white border border-blue-400/40" : "bg-navy-900 text-navy-300 border border-transparent"}`}>
                      {tag} ({papers.filter((p) => paperSources(p).includes(tag)).length})
                    </button>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto border-t border-navy-600/30">
                <table className="sx-table">
                  <thead><tr><th>#</th><th>Paper title</th><th>Source(s)</th><th>DOI</th><th>Year</th><th>Use</th><th></th></tr></thead>
                  <tbody>
                    {collectorVisiblePapers.length === 0 ? (
                      <tr><td colSpan={7} className="py-8 text-center text-navy-400">No papers collected yet. Run Auto collect live or upload PDFs above.</td></tr>
                    ) : collectorVisiblePapers.map((p) => {
                      const idx = papers.indexOf(p);
                      return (
                        <tr key={idx}>
                          <td className="font-mono text-navy-400">{idx + 1}</td>
                          <td className="font-medium text-white max-w-sm">
                            {p.title}
                            {p.is_sample && <span className="ml-2 text-[10px] text-amber-300">(illustrative)</span>}
                            {p.pdf_filename && <div className="text-[10px] text-blue-300/90 mt-0.5">PDF: {p.pdf_filename}{p.page_count ? ` · ${p.page_count}p` : ""}</div>}
                          </td>
                          <td>
                            <div className="flex flex-wrap gap-1 max-w-[160px]">
                              {paperSources(p).map((t) => (
                                <span key={t} className={`rounded px-1.5 py-0.5 text-[10px] border ${t === "Uploaded PDF" ? "border-emerald-400/35 bg-emerald-950/50 text-emerald-200" : "border-navy-600/60 bg-navy-900 text-navy-200"}`}>{t}</span>
                              ))}
                            </div>
                          </td>
                          <td className="font-mono text-[11px]">{p.doi ? <a href={`https://doi.org/${p.doi}`} target="_blank" rel="noreferrer" className="text-blue-300 hover:underline">{p.doi}</a> : "—"}</td>
                          <td className="font-mono">{p.year || "—"}</td>
                          <td>
                            <button
                              onClick={() => {
                                const n = [...papers];
                                n[idx].decision = n[idx].decision === "selected" ? "pending" : "selected";
                                setPapers(n);
                              }}
                              className={`rounded px-2 py-0.5 text-[10px] border ${p.decision === "selected" ? "border-emerald-400 bg-emerald-950/60 text-emerald-200" : "border-navy-600 text-navy-300"}`}
                            >
                              {p.decision === "selected" ? "Selected" : "Select"}
                            </button>
                          </td>
                          <td>
                            <button onClick={() => setPapers((prev) => prev.filter((_, i) => i !== idx))} className="p-1 text-navy-400 hover:text-rose-300"><Trash2 className="h-3.5 w-3.5" /></button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 3. TOC GENERATOR (AUTO FIRST, MANUAL LAST) */}
          {stage === "toc" && (
            <div className="space-y-6">
              <div className="sx-card p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-white">Auto-Generate Table of Contents</h2>
                    <p className="mt-0.5 text-xs text-navy-300">
                      Uses your title, <strong className="text-white">{activePapers.length}</strong> paper(s),{" "}
                      <strong className="text-white">{sourceFiles.length}</strong> uploaded file(s), and target{" "}
                      <strong className="text-white">{wordLimit.toLocaleString()} words / {pageCount} pages</strong>.
                      {tocMode && <span className="ml-2 rounded border border-navy-600/60 bg-navy-900 px-1.5 py-0.5 font-mono text-[10px] text-blue-300">{tocMode}</span>}
                    </p>
                  </div>
                  <button disabled={busy} onClick={runTocGen} className="sx-btn-primary text-xs">
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    Generate TOC from Papers &amp; Files
                  </button>
                </div>

                {tocNote && <div className="rounded-lg border border-blue-500/30 bg-blue-950/25 px-3.5 py-2 text-xs text-blue-200">{tocNote}</div>}

                <div className="space-y-2 border-t border-navy-600/30 pt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-navy-200">Generated Outline ({toc.length} sections)</span>
                    <button onClick={() => { setToc(defaultToc); setTocMode(""); setTocNote(""); }} className="text-[11px] text-navy-400 hover:text-white">Reset default</button>
                  </div>
                  {toc.map((item, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <input className="sx-input py-1.5 text-xs flex-1" value={item} onChange={(e) => { const n = [...toc]; n[i] = e.target.value; setToc(n); }} />
                      <button onClick={() => { if (i === 0) return; const n = [...toc]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setToc(n); }} className="sx-btn-navy px-2 py-1.5 text-xs"><ArrowUp className="h-3.5 w-3.5" /></button>
                      <button onClick={() => { if (i === toc.length - 1) return; const n = [...toc]; [n[i], n[i + 1]] = [n[i + 1], n[i]]; setToc(n); }} className="sx-btn-navy px-2 py-1.5 text-xs"><ArrowDown className="h-3.5 w-3.5" /></button>
                      <button onClick={() => setToc(toc.filter((_, idx) => idx !== i))} className="sx-btn-danger px-2 py-1.5 text-xs"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  ))}
                </div>

                <button onClick={() => { setTocApproved(true); saveProject(true); setStage("manuscript"); flash("Table of Contents approved."); }} className="sx-btn-primary text-xs">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Final Submit Table of Contents →
                </button>
              </div>

              <div className="sx-card p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-white">Manual Additions &amp; Section Library</h3>
                  <p className="mt-0.5 text-xs text-navy-300">Add a custom section manually or append standard headings at the end.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    className="sx-input text-xs flex-1 min-w-[220px]"
                    placeholder="Add custom heading..."
                    value={manualHeading}
                    onChange={(e) => setManualHeading(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && manualHeading.trim()) {
                        setToc([...toc, manualHeading.trim()]);
                        setManualHeading("");
                      }
                    }}
                  />
                  <button onClick={() => { if (!manualHeading.trim()) return; setToc([...toc, manualHeading.trim()]); setManualHeading(""); }} className="sx-btn-navy text-xs">
                    <Plus className="h-3.5 w-3.5" /> Add manual heading
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 border-t border-navy-600/25 pt-3">
                  {sectionLibrary.map((s) => (
                    <button key={s} onClick={() => setToc([...toc, `${toc.length + 1}. ${s}`])} className="rounded-md border border-navy-600/50 bg-navy-900 px-2.5 py-1 text-[11px] text-navy-200 hover:border-blue-400 hover:text-white">
                      + {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 4. MANUSCRIPT WRITER */}
          {stage === "manuscript" && (
            <div className="space-y-5">
              <div className="sx-card p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5 text-navy-300">
                    Word limit:
                    <input type="number" min={200} max={100000} className="sx-input w-24 py-1 text-xs font-mono" value={wordLimit} onChange={(e) => setWordLimit(Math.max(200, Number(e.target.value) || defaultWordLimit))} />
                  </label>
                  <label className="flex items-center gap-1.5 text-navy-300">
                    Pages:
                    <input type="number" min={1} max={500} className="sx-input w-20 py-1 text-xs font-mono" value={pageCount} onChange={(e) => setPageCount(Math.max(1, Number(e.target.value) || defaultPages))} />
                  </label>
                  <span className="text-navy-300">
                    Written: <strong className="font-mono text-white">{currentWordCount.toLocaleString()}</strong> / {wordLimit.toLocaleString()} w (~{estPagesWritten}p) · Files: <strong className="text-white">{sourceFiles.length}</strong> · Papers: <strong className="text-white">{activePapers.length}</strong>
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button disabled={busy} onClick={runManuscriptGen} className="sx-btn-primary text-xs py-1.5">
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    Generate Manuscript
                  </button>
                  <button onClick={() => exportManuscript("docx")} className="sx-btn-navy text-xs py-1.5"><Download className="h-3.5 w-3.5" /> Export DOCX</button>
                  <button onClick={() => exportManuscript("pdf")} className="sx-btn-navy text-xs py-1.5"><Download className="h-3.5 w-3.5" /> Export PDF</button>
                </div>
              </div>

              {manuscriptNote && <div className="rounded-lg border border-blue-500/30 bg-blue-950/25 px-4 py-2 text-xs text-blue-200">{manuscriptNote}</div>}

              <textarea
                rows={18}
                className="sx-input text-sm leading-relaxed font-sans"
                placeholder={`Click Generate Manuscript to draft your ${moduleName} output using your TOC, ${activePapers.length} paper(s), and ${sourceFiles.length} uploaded file(s)...`}
                value={manuscript}
                onChange={(e) => setManuscript(e.target.value)}
              />

              <div className="sx-card p-4 space-y-3 text-xs">
                <div className="font-medium text-white">Figures &amp; Tables Captions</div>
                <div className="flex flex-wrap gap-2">
                  <input className="sx-input text-xs flex-1 min-w-[200px]" placeholder="Caption description..." value={newCaption} onChange={(e) => setNewCaption(e.target.value)} />
                  <button onClick={() => { if (!newCaption.trim()) return; setFigures([...figures, `Figure ${figures.length + 1}: ${newCaption.trim()}`]); setNewCaption(""); }} className="sx-btn-navy text-xs">+ Figure</button>
                  <button onClick={() => { if (!newCaption.trim()) return; setTables([...tables, `Table ${tables.length + 1}: ${newCaption.trim()}`]); setNewCaption(""); }} className="sx-btn-navy text-xs">+ Table</button>
                </div>
                {(figures.length > 0 || tables.length > 0) && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-navy-200">
                    {figures.map((fg, i) => <div key={i} className="flex justify-between rounded bg-navy-900/70 px-3 py-1.5"><span>{fg}</span><button onClick={() => setFigures(figures.filter((_, x) => x !== i))} className="text-rose-400">×</button></div>)}
                    {tables.map((tb, i) => <div key={i} className="flex justify-between rounded bg-navy-900/70 px-3 py-1.5"><span>{tb}</span><button onClick={() => setTables(tables.filter((_, x) => x !== i))} className="text-rose-400">×</button></div>)}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 5. REFERENCE MANAGER */}
          {stage === "references" && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className="sx-card p-5 space-y-4">
                  <h2 className="text-sm font-semibold text-white">Extract References From Manuscript</h2>
                  <label className="flex cursor-pointer flex-col items-center rounded-xl border border-dashed border-navy-500/70 bg-navy-950/60 p-6 text-center text-xs hover:border-blue-400">
                    <Upload className="h-6 w-6 text-blue-300 mb-2" />
                    <span className="font-medium text-white">Upload PDF, DOCX, or TXT manuscript</span>
                    <input type="file" accept=".pdf,.docx,.txt,.md" className="hidden" onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const fd = new FormData();
                      fd.append("file", f);
                      try {
                        setRefExtractRes(await apiFetch("/review-writing/references/extract", { method: "POST", body: fd }));
                        flash(`Parsed ${f.name}.`);
                      } catch (ex: any) { flash("", ex.message); }
                    }} />
                  </label>
                  <div className="flex gap-2 items-end">
                    <div className="flex-1">
                      <label className="sx-label">Referencing style (9 styles)</label>
                      <select className="sx-input text-xs" value={refStyle} onChange={(e) => setRefStyle(e.target.value)}>
                        {CITATION_STYLES.map((s) => <option key={s}>{s}</option>)}
                      </select>
                    </div>
                    <button onClick={runFormatRefs} className="sx-btn-primary text-xs py-2">Format list</button>
                  </div>
                </div>

                <div className="sx-card p-5 space-y-2.5 text-xs">
                  <h2 className="text-sm font-semibold text-white">Validation Checklist</h2>
                  {[
                    "DOI resolution and metadata match",
                    "Title, authors and publication year",
                    "Journal and publisher verification",
                    "Duplicate reference detection",
                    "In-text citation ↔ bibliography matching",
                    "Missing or unverified references flagged",
                  ].map((c) => <div key={c} className="text-navy-200">◈ {c}</div>)}
                  {refExtractRes && (
                    <div className="mt-3 rounded-lg bg-navy-950/75 border border-navy-600/40 p-3 space-y-1">
                      <div className="font-semibold text-white">Extracted from {refExtractRes.filename}:</div>
                      <div>DOIs found: <strong className="text-blue-300">{refExtractRes.doi_count}</strong> · Numeric cites: {refExtractRes.in_text_numeric_citations} · Author-year: {refExtractRes.in_text_author_year_citations}</div>
                    </div>
                  )}
                </div>
              </div>

              {formattedRefs && (
                <div className="sx-card p-5 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-white">{formattedRefs.style} Bibliography ({formattedRefs.count})</span>
                    <div className="flex gap-2">
                      <button onClick={() => navigator.clipboard.writeText(formattedRefs.citations.map((c: any) => c.citation).join("\n"))} className="sx-btn-navy px-2.5 py-1 text-[11px]"><Copy className="h-3 w-3" /> Copy all</button>
                      <button onClick={syncToReferenceXpert} className="sx-btn-navy px-2.5 py-1 text-[11px]">Sync to ReferenceXpert</button>
                    </div>
                  </div>
                  {formattedRefs.unverified_or_missing_doi_count > 0 && (
                    <div className="text-amber-300">Note: {formattedRefs.unverified_or_missing_doi_count} entry/entries are illustrative samples or missing a DOI.</div>
                  )}
                  <div className="space-y-1.5">
                    {formattedRefs.citations.map((c: any) => <p key={c.index} className="text-navy-100 leading-relaxed">{c.citation}</p>)}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 6. TRUST REPORT */}
          {stage === "trust" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-navy-300">
                  Paragraph-level traceability against <strong className="text-white">{activePapers.length}</strong> paper(s) and <strong className="text-white">{sourceFiles.length}</strong> uploaded DOCX/PDF/PPTX file(s).
                </p>
                <button disabled={busy} onClick={runTrust} className="sx-btn-primary text-xs">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ClipboardCheck className="h-3.5 w-3.5" />}
                  Run Trust Audit
                </button>
              </div>

              <div className="flex flex-wrap gap-2 text-[11px]">
                <span className={`sx-badge border ${HIGHLIGHT_STYLES.yellow}`}>Yellow · Key concept</span>
                <span className={`sx-badge border ${HIGHLIGHT_STYLES.blue}`}>Blue · Scientific property</span>
                <span className={`sx-badge border ${HIGHLIGHT_STYLES.green}`}>Green · Supported claim</span>
                <span className={`sx-badge border ${HIGHLIGHT_STYLES.pink}`}>Pink · Finding</span>
                <span className={`sx-badge border ${HIGHLIGHT_STYLES.purple}`}>Purple · Application</span>
              </div>

              {trustRes && (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 divide-x divide-navy-700/40 border-y border-navy-600/30 py-3 text-center text-xs">
                    <div><div className="font-mono text-xl font-semibold text-white">{trustRes.paragraphs_audited}</div><div className="text-navy-400">Paragraphs audited</div></div>
                    <div><div className="font-mono text-xl font-semibold text-emerald-300">{trustRes.trace_matched_count}</div><div className="text-navy-400">Trace matched</div></div>
                    <div><div className="font-mono text-xl font-semibold text-amber-300">{trustRes.needs_citation_count}</div><div className="text-navy-400">Needs citation</div></div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="sx-table">
                      <thead><tr><th>Element</th><th>Excerpt</th><th>Category</th><th>Source trace</th><th>Status</th></tr></thead>
                      <tbody>
                        {trustRes.rows.map((r: any) => (
                          <tr key={r.element}>
                            <td className="font-medium text-white whitespace-nowrap">{r.element}</td>
                            <td className="text-navy-200 max-w-xs">{r.excerpt}</td>
                            <td><span className={`sx-badge border text-[10px] ${HIGHLIGHT_STYLES[r.highlight_color] || HIGHLIGHT_STYLES.yellow}`}>{r.highlight_label}</span></td>
                            <td className="text-navy-300 max-w-xs">{r.matched_source}</td>
                            <td className="whitespace-nowrap">{r.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="text-[11px] text-navy-400">{trustRes.disclaimer}</div>
                </div>
              )}
            </div>
          )}
        </div>
      </SubscriptionGate>
    </DashboardShell>
  );
}
