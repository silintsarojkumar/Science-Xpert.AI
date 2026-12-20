"use client";

import React, { useEffect, useRef, useState } from "react";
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
  GitBranch,
  Home,
  ListChecks,
  Loader2,
  Mic,
  Plus,
  Quote,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { SubscriptionGate } from "@/components/SubscriptionGate";
import { useShree } from "@/contexts/ShreeContext";
import { apiFetch, downloadBlob, exportSvgElementToPng, formatDateTime } from "@/lib/api";

type StageId =
  | "home"
  | "collector"
  | "screening"
  | "gaps"
  | "toc"
  | "manuscript"
  | "diagram"
  | "references"
  | "trust"
  | "plagiarism";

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
  justification?: string;
  pdf_filename?: string;
  page_count?: number;
  char_count?: number;
  metadata_source?: string;
}

const STAGES: { id: StageId; label: string; icon: any }[] = [
  { id: "home", label: "Dashboard", icon: Home },
  { id: "collector", label: "Paper Collector", icon: BookOpen },
  { id: "screening", label: "Extract Screening", icon: Search },
  { id: "gaps", label: "Research Gaps", icon: Sparkles },
  { id: "toc", label: "TOC Generator", icon: ListChecks },
  { id: "manuscript", label: "Manuscript Writer", icon: FileText },
  { id: "diagram", label: "Diagram Generator", icon: GitBranch },
  { id: "references", label: "Reference Manager", icon: Quote },
  { id: "trust", label: "Trust Report", icon: ClipboardCheck },
  { id: "plagiarism", label: "AI & Plag Checker", icon: ShieldAlert },
];

const DEFAULT_TOC = [
  "1. Introduction",
  "2. Literature Review and Current State of Research",
  "3. Scientific Background and Mechanistic Insights",
  "4. Critical Analysis of Existing Evidence",
  "5. Research Gaps and Future Perspectives",
  "6. Conclusion",
];

const SECTION_LIBRARY = [
  "Abstract",
  "Keywords",
  "Scope and Methodology",
  "Search Strategy",
  "Mechanistic Background",
  "Critical Comparison of Studies",
  "Safety and Toxicity",
  "Regulatory Considerations",
  "Limitations of Current Evidence",
  "Future Perspectives",
  "Conclusion",
  "Declarations",
  "Acknowledgements",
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

export default function ReviewWritingXpertPage() {
  const { effectiveVoiceEnabled, setContextData } = useShree();
  const [stage, setStage] = useState<StageId>("home");
  const [projectId, setProjectId] = useState<number | null>(null);
  const [savedProjects, setSavedProjects] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  // Core Review Project State
  const [title, setTitle] = useState("");
  const [sources, setSources] = useState<any[]>(DEFAULT_SOURCES);
  const [papers, setPapers] = useState<PaperRow[]>([]);
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [pdfUploading, setPdfUploading] = useState(false);
  const [screenFilter, setScreenFilter] = useState<"all" | "selected" | "excluded" | "pending">("all");
  const [manualPaper, setManualPaper] = useState({ title: "", doi: "", authors: "", journal: "", year: "" });

  const [gaps, setGaps] = useState({
    identified_gaps: "",
    novelty_opportunities: "",
    mode: "",
  });

  const [toc, setToc] = useState<string[]>(DEFAULT_TOC);
  const [tocApproved, setTocApproved] = useState(false);
  const [tocMode, setTocMode] = useState("");
  const [tocNote, setTocNote] = useState("");
  const [manualHeading, setManualHeading] = useState("");

  const [manuscript, setManuscript] = useState("");
  const [manuscriptNote, setManuscriptNote] = useState("");
  const [figures, setFigures] = useState<string[]>([]);
  const [tables, setTables] = useState<string[]>([]);
  const [newCaption, setNewCaption] = useState("");

  // Diagram Generator
  const [diagramPreviewUrl, setDiagramPreviewUrl] = useState<string | null>(null);
  const [diagramFileName, setDiagramFileName] = useState("");
  const [diagramInstructions, setDiagramInstructions] = useState("Literature Search -> Screening -> Gap Synthesis -> Draft Manuscript -> Trust Audit");
  const [diagramNodes, setDiagramNodes] = useState<string[]>(["Literature Search", "Extract Screening", "Gap Synthesis", "Draft Manuscript", "Trust Audit"]);
  const svgRef = useRef<SVGSVGElement>(null);

  // Reference Manager
  const [refStyle, setRefStyle] = useState("Vancouver");
  const [refExtractRes, setRefExtractRes] = useState<any>(null);
  const [formattedRefs, setFormattedRefs] = useState<any>(null);

  // Trust Report
  const [trustRes, setTrustRes] = useState<any>(null);

  // AI & Plagiarism Checker
  const [plagSourceText, setPlagSourceText] = useState("");
  const [excludeQuotes, setExcludeQuotes] = useState(true);
  const [excludeBib, setExcludeBib] = useState(true);
  const [plagFileName, setPlagFileName] = useState("");
  const [plagText, setPlagText] = useState("");
  const [plagRes, setPlagRes] = useState<any>(null);

  const selectedPapers = papers.filter((p) => p.decision === "selected");
  const excludedPapers = papers.filter((p) => p.decision === "excluded");

  const flash = (ok: string, error = "") => {
    setMsg(ok);
    setErr(error);
  };

  const loadSaved = () =>
    apiFetch<any[]>("/modules/documents/review-writing-xpert")
      .then(setSavedProjects)
      .catch(() => {});

  useEffect(() => {
    loadSaved();
  }, []);

  useEffect(() => {
    setContextData({ review_title: title, stage, collected: papers.length, selected: selectedPapers.length, toc_count: toc.length });
  }, [title, stage, papers.length, selectedPapers.length, toc.length, setContextData]);

  const saveProject = async (quiet = false) => {
    if (!title.trim()) {
      if (!quiet) flash("", "Enter a review article title first.");
      return;
    }
    const payload = {
      module_name: "review-writing-xpert",
      title: title.trim(),
      doc_type: "review_project",
      content_json: {
        title: title.trim(),
        papers,
        gaps,
        toc,
        tocApproved,
        manuscript,
        figures,
        tables,
        diagramInstructions,
        diagramNodes,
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
      if (!quiet) flash("Review project saved to database.");
      loadSaved();
    } catch (e: any) {
      if (!quiet) flash("", e.message);
    }
  };

  const openSavedProject = (doc: any) => {
    const c = doc.content_json || {};
    setProjectId(doc.id);
    setTitle(c.title || doc.title || "");
    setPapers(Array.isArray(c.papers) ? c.papers : []);
    if (c.gaps) {
      setGaps({
        identified_gaps: c.gaps.identified_gaps || "",
        novelty_opportunities: c.gaps.novelty_opportunities || "",
        mode: c.gaps.mode || "",
      });
    }
    setToc(Array.isArray(c.toc) && c.toc.length ? c.toc : DEFAULT_TOC);
    setTocApproved(Boolean(c.tocApproved));
    setManuscript(c.manuscript || "");
    setFigures(Array.isArray(c.figures) ? c.figures : []);
    setTables(Array.isArray(c.tables) ? c.tables : []);
    if (c.diagramInstructions) setDiagramInstructions(c.diagramInstructions);
    if (Array.isArray(c.diagramNodes)) setDiagramNodes(c.diagramNodes);
    if (c.refStyle) setRefStyle(c.refStyle);
    setStage("collector");
    flash(`Loaded "${doc.title}".`);
  };

  const collectLivePapers = async (qOverride?: string) => {
    const q = (qOverride ?? title).trim();
    if (!q) {
      flash("", "Please enter a review article title first.");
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
      const next: PaperRow[] = (res.papers || []).map((p: any) => ({ ...p, decision: "pending", justification: "" }));
      setPapers((prev) => {
        // Keep previously manually uploaded PDFs / manual rows when re-running auto collect
        const manualKept = prev.filter((x) => x.source === "Uploaded PDF" || x.source === "Manual");
        return [...manualKept, ...next];
      });
      setSourceFilter("all");
      setStage("collector");
      if (next.length > 0) {
        const liveCount = (res.sources || []).filter((s: any) => s.status === "live" && (s.count ?? 0) > 0).length;
        flash(`Collected ${next.length} unique papers across ${liveCount} live index(es). Click any source card below to filter.`);
      } else flash("", "No papers returned (check internet access or try broader keywords). You can add papers manually, upload PDFs, or load the illustrative sample preview.");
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
        decision: "pending",
        justification: "",
      }));
      if (added.length > 0) {
        setPapers((prev) => [...added, ...prev]);
        setSourceFilter("all");
      }
      const errNote = (res.errors || []).length ? ` Warnings: ${(res.errors || []).join(" · ")}` : "";
      flash(`Added ${added.length} uploaded PDF paper(s) to the list below.${errNote}`);
    } catch (e: any) {
      flash("", e.message);
    } finally {
      setPdfUploading(false);
    }
  };

  const loadSample = async () => {
    try {
      const res = await apiFetch<any>("/review-writing/sample-papers");
      setPapers((res.papers || []).map((p: any) => ({ ...p, decision: "pending", justification: "" })));
      flash("Loaded illustrative sample preview only — NOT retrieved or verified from live APIs.");
    } catch (e: any) {
      flash("", e.message);
    }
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
    flash("Listening for your review article title...");
  };

  const runGapReport = async () => {
    setBusy(true);
    flash("", "");
    try {
      const res = await apiFetch<any>("/review-writing/gaps", {
        method: "POST",
        body: JSON.stringify({ title, papers: selectedPapers.length ? selectedPapers : papers }),
      });
      setGaps({
        identified_gaps: res.identified_gaps || "",
        novelty_opportunities: res.novelty_opportunities || "",
        mode: res.mode || "",
      });
      flash(
        res.mode === "llm_grounded"
          ? `Identified Research Gaps & Novelty Opportunities generated (${res.model || res.provider}).`
          : `Research gap & hypothesis checklist generated (${res.mode}).`
      );
    } catch (e: any) {
      flash("", e.message);
    } finally {
      setBusy(false);
    }
  };

  const runTocGen = async () => {
    setBusy(true);
    flash("", "");
    try {
      const res = await apiFetch<any>("/review-writing/toc", {
        method: "POST",
        body: JSON.stringify({
          title: title || "Scientific Review Article",
          papers: selectedPapers.length ? selectedPapers : papers,
          identified_gaps: gaps.identified_gaps,
          novelty_opportunities: gaps.novelty_opportunities,
        }),
      });
      if (Array.isArray(res.toc) && res.toc.length > 0) {
        setToc(res.toc);
        setTocApproved(false);
        setTocMode(res.mode || "");
        setTocNote(res.note || "");
        flash(`Table of Contents generated from your research paper(s) (${res.toc.length} sections).`);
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
        body: JSON.stringify({ title: title || "Review Manuscript", toc, papers: selectedPapers.length ? selectedPapers : papers }),
      });
      setManuscript(res.manuscript);
      setManuscriptNote(res.note);
      flash(res.mode === "llm_draft" ? "AI-assisted draft generated from your selected papers." : "Structured outline scaffold ready.");
    } catch (e: any) {
      flash("", e.message);
    } finally {
      setBusy(false);
    }
  };

  const runFormatRefs = async () => {
    const list = selectedPapers.length ? selectedPapers : papers;
    if (!list.length) {
      flash("", "Collect or add papers first.");
      return;
    }
    try {
      const res = await apiFetch<any>("/review-writing/references/format", {
        method: "POST",
        body: JSON.stringify({ papers: list, style: refStyle }),
      });
      setFormattedRefs(res);
      flash(`Formatted ${res.count} references in ${res.style} style.`);
    } catch (e: any) {
      flash("", e.message);
    }
  };

  const syncToReferenceXpert = async () => {
    const list = selectedPapers.length ? selectedPapers : papers;
    if (!list.length) {
      flash("", "No selected papers to sync.");
      return;
    }
    let added = 0;
    for (const p of list.slice(0, 20)) {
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
            collection_name: title.slice(0, 80) || "ReviewWritingXpert",
          }),
        });
        added++;
      } catch {
        // skip individual error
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
          papers: selectedPapers.length ? selectedPapers : papers,
          figures_count: figures.length,
          tables_count: tables.length,
          flowcharts_count: diagramNodes.length > 0 ? 1 : 0,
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

  const cleanTextForPlag = (raw: string) => {
    let t = raw;
    if (excludeQuotes) t = t.replace(/"[^"]{4,}"/g, " ");
    if (excludeBib) t = t.split(/##?\s*References\b/i)[0];
    return t.trim();
  };

  const runPlagCheck = async () => {
    const raw = (plagText || manuscript).trim();
    const cleaned = cleanTextForPlag(raw);
    if (cleaned.length < 20) {
      flash("", "Provide at least 20 characters of manuscript text (or write in Manuscript Writer first).");
      return;
    }
    setBusy(true);
    flash("", "");
    const sourcesToCompare: { label: string; text: string }[] = [];
    if (plagSourceText.trim()) sourcesToCompare.push({ label: "Pasted source", text: plagSourceText.trim() });
    selectedPapers.forEach((p, i) => {
      if (p.abstract && p.abstract.length > 40 && !p.is_sample) {
        sourcesToCompare.push({ label: `Paper [${i + 1}] ${p.title.slice(0, 40)}`, text: p.abstract });
      }
    });
    try {
      const res = await apiFetch<any>("/modules/ai-plag/analyze", {
        method: "POST",
        body: JSON.stringify({ text: cleaned, sources: sourcesToCompare, ngram_size: 5 }),
      });
      setPlagRes(res);
      flash("Similarity & stylistic analysis complete.");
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
      `review-manuscript.${fmt}`,
      {
        method: "POST",
        body: JSON.stringify({
          title: title || "Review Manuscript",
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

  const collectorVisiblePapers = papers.filter((p) => {
    if (sourceFilter === "all") return true;
    return paperSources(p).includes(sourceFilter);
  });

  const availableSourceTags = Array.from(
    new Set(papers.flatMap((p) => paperSources(p)))
  );

  const visiblePapers = papers.filter((p) => {
    if (screenFilter === "all") return true;
    return (p.decision || "pending") === screenFilter;
  });

  const diagW = Math.max(760, diagramNodes.length * 190 + 40);

  return (
    <DashboardShell featureSlug="review-writing-xpert">
      <SubscriptionGate>
        <div className="space-y-5">
          {/* Header & Actions */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-navy-600/30 pb-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-white">ReviewWritingXpert</h1>
              <p className="mt-1 text-sm text-navy-300">
                10-stage evidence-led review workflow — live literature search, screening, gaps, TOC, drafting, diagrams, references, trust audit &amp; similarity check.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-navy-800 px-3 py-1 text-[11px] text-navy-200">
                <span className={`h-1.5 w-1.5 rounded-full ${title ? "bg-emerald-400" : "bg-navy-400"}`} />
                {title ? "Project active" : "Not started"}
              </span>
              <button onClick={() => saveProject(false)} className="sx-btn-navy text-xs py-1.5">
                <Save className="h-3.5 w-3.5" /> Save project
              </button>
            </div>
          </div>

          {/* 10-Stage Navigation Strip */}
          <nav className="flex flex-wrap gap-1.5 border-b border-navy-600/25 pb-3">
            {STAGES.map((st) => {
              const active = stage === st.id;
              return (
                <button
                  key={st.id}
                  onClick={() => { setStage(st.id); flash("", ""); }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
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

          {msg && <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-4 py-2 text-xs text-emerald-200">{msg}</div>}
          {err && <div className="rounded-lg border border-rose-500/30 bg-rose-950/40 px-4 py-2 text-xs text-rose-200">{err}</div>}

          {/* 1. MAIN DASHBOARD */}
          {stage === "home" && (
            <div className="space-y-6">
              <div className="sx-card-3d p-7 sm:p-10 text-center space-y-5">
                <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-blue-300">
                  Scientific literature workflow
                </div>
                <h2 className="text-2xl sm:text-3xl font-semibold text-white tracking-tight">
                  What review are you working on?
                </h2>
                <p className="text-sm text-navy-300 max-w-xl mx-auto">
                  Enter your review article title to search live open databases (OpenAlex, Crossref, Europe PMC, PubMed) and launch all 10 stages.
                </p>
                <div className="mx-auto flex max-w-3xl flex-wrap gap-2 rounded-xl border border-navy-500/50 bg-navy-950/80 p-2 sm:flex-nowrap">
                  <input
                    className="flex-1 bg-transparent px-3 py-2 text-sm text-white outline-none placeholder-navy-400"
                    placeholder="e.g. Cyclodextrin-Based Strategies for Improving Solubility of BCS Class II Drugs"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && collectLivePapers()}
                  />
                  <button onClick={voiceTitleInput} className="sx-btn-navy text-xs py-2 shrink-0">
                    <Mic className="h-3.5 w-3.5 text-blue-300" /> Voice
                  </button>
                  <button disabled={busy} onClick={() => collectLivePapers()} className="sx-btn-primary text-xs py-2 shrink-0">
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    Generate Review Workflow
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 divide-y divide-navy-700/40 border-y border-navy-600/30 py-4 sm:grid-cols-4 sm:divide-y-0 sm:divide-x text-xs">
                <div className="py-2 sm:py-0 sm:pr-5"><div className="text-navy-300">Workflow stages</div><div className="mt-1 font-mono text-xl font-semibold text-white">10</div></div>
                <div className="py-2 sm:py-0 sm:px-5"><div className="text-navy-300">Collected papers</div><div className="mt-1 font-mono text-xl font-semibold text-white">{papers.length}</div></div>
                <div className="py-2 sm:py-0 sm:px-5"><div className="text-navy-300">Selected after screen</div><div className="mt-1 font-mono text-xl font-semibold text-white">{selectedPapers.length}</div></div>
                <div className="py-2 sm:py-0 sm:pl-5"><div className="text-navy-300">Export formats</div><div className="mt-1 font-mono text-lg font-semibold text-white">DOCX · PDF</div></div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3 text-xs">
                <div className="sx-card p-4"><div className="font-semibold text-white">01 · Collect</div><p className="mt-1 text-navy-300">Search OpenAlex, Crossref, Europe PMC, and PubMed live into one deduplicated register.</p></div>
                <div className="sx-card p-4"><div className="font-semibold text-white">02 · Evaluate</div><p className="mt-1 text-navy-300">Screen records with justifications and map research gaps backed by abstracts and DOIs.</p></div>
                <div className="sx-card p-4"><div className="font-semibold text-white">03 · Create &amp; Audit</div><p className="mt-1 text-navy-300">Finalize TOC, draft manuscript, add diagrams, format citations, and run Trust &amp; Similarity audits.</p></div>
              </div>

              {savedProjects.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-medium text-white">Saved review projects ({savedProjects.length})</h3>
                  <div className="divide-y divide-navy-700/40 border-t border-navy-600/30">
                    {savedProjects.map((d) => (
                      <div key={d.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                        <button onClick={() => openSavedProject(d)} className="text-left min-w-0 flex-1">
                          <div className="font-medium text-white hover:text-blue-300 truncate">{d.title}</div>
                          <div className="text-[11px] text-navy-400">Updated {formatDateTime(d.updated_at)}</div>
                        </button>
                        <button onClick={async () => { await apiFetch(`/modules/documents/${d.id}`, { method: "DELETE" }); if (projectId === d.id) setProjectId(null); loadSaved(); }} className="text-rose-400 hover:text-rose-300 p-1">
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
                  <label className="sx-label">Search query / review title</label>
                  <input className="sx-input text-sm" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Enter scientific keywords or review title" />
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
                  const dotColor =
                    s.status === "live"
                      ? "bg-emerald-400"
                      : s.status === "error"
                      ? "bg-rose-400"
                      : "bg-amber-400";
                  const fallbackSearchUrl =
                    s.search_url ||
                    (s.name === "Google Scholar"
                      ? `https://scholar.google.com/scholar?q=${encodeURIComponent(title || "")}`
                      : s.name === "ScienceDirect"
                      ? `https://www.sciencedirect.com/search?qs=${encodeURIComponent(title || "")}`
                      : s.name === "Scopus"
                      ? `https://www.scopus.com/results/results.uri?s=TITLE-ABS-KEY(${encodeURIComponent(title || "")})`
                      : s.name === "Web of Science"
                      ? "https://www.webofscience.com/wos/woscc/basic-search"
                      : "");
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
                        {fallbackSearchUrl && (
                          <a
                            href={fallbackSearchUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="mt-0.5 inline-flex items-center gap-0.5 text-[10px] text-blue-300 hover:underline"
                          >
                            Search <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-sm font-semibold text-white">{s.count ?? "—"}</div>
                        {typeof s.unique_count === "number" && s.count !== null && s.unique_count !== s.count && (
                          <div className="text-[9px] text-navy-400">{s.unique_count} new</div>
                        )}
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
                    {pdfUploading ? (
                      <Loader2 className="h-5 w-5 animate-spin text-blue-300 mb-1.5" />
                    ) : (
                      <Upload className="h-5 w-5 text-blue-300 mb-1.5" />
                    )}
                    <span className="font-medium text-white">
                      {pdfUploading ? "Extracting metadata & DOI..." : "Choose PDF file(s) to add to list below"}
                    </span>
                    <span className="mt-1 text-[10px] text-navy-400">
                      Auto-extracts title, DOI (Crossref enrichment if available), year &amp; abstract excerpt
                    </span>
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
                              decision: "pending",
                            },
                            ...prev,
                          ]);
                          setManualPaper({ title: "", doi: "", authors: "", journal: "", year: "" });
                          flash("Manual paper added to the list below.");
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
                  <span className="text-navy-400 mr-1">Filter list:</span>
                  <button
                    onClick={() => setSourceFilter("all")}
                    className={`rounded-md px-2.5 py-1 ${sourceFilter === "all" ? "bg-blue-600/30 text-white border border-blue-400/40" : "bg-navy-900 text-navy-300 border border-transparent hover:text-white"}`}
                  >
                    All ({papers.length})
                  </button>
                  {availableSourceTags.map((tag) => {
                    const cnt = papers.filter((p) => paperSources(p).includes(tag)).length;
                    return (
                      <button
                        key={tag}
                        onClick={() => setSourceFilter(tag)}
                        className={`rounded-md px-2.5 py-1 ${sourceFilter === tag ? "bg-blue-600/30 text-white border border-blue-400/40" : "bg-navy-900 text-navy-300 border border-transparent hover:text-white"}`}
                      >
                        {tag} ({cnt})
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="overflow-x-auto border-t border-navy-600/30">
                <table className="sx-table">
                  <thead><tr><th>#</th><th>Paper title</th><th>Source(s)</th><th>DOI</th><th>Journal / Publisher</th><th>Year</th><th>Link</th><th></th></tr></thead>
                  <tbody>
                    {collectorVisiblePapers.length === 0 ? (
                      <tr><td colSpan={8} className="py-8 text-center text-navy-400">{papers.length === 0 ? "No papers collected yet. Run Auto collect live, upload a PDF, or Load sample preview." : `No collected papers match source filter "${sourceFilter}".`}</td></tr>
                    ) : collectorVisiblePapers.map((p) => {
                      const idx = papers.indexOf(p);
                      const srcTags = paperSources(p);
                      return (
                        <tr key={idx}>
                          <td className="font-mono text-navy-400">{idx + 1}</td>
                          <td className="font-medium text-white max-w-sm">
                            {p.title}
                            {p.is_sample && <span className="ml-2 text-[10px] text-amber-300">(illustrative)</span>}
                            {p.pdf_filename && (
                              <div className="mt-0.5 text-[10px] text-blue-300/90">
                                PDF: {p.pdf_filename}{p.page_count ? ` · ${p.page_count}p` : ""}{p.metadata_source ? ` · ${p.metadata_source}` : ""}
                              </div>
                            )}
                          </td>
                          <td>
                            <div className="flex flex-wrap gap-1 max-w-[170px]">
                              {srcTags.map((t) => (
                                <span
                                  key={t}
                                  className={`rounded px-1.5 py-0.5 text-[10px] border ${
                                    t === "Uploaded PDF"
                                      ? "border-emerald-400/35 bg-emerald-950/50 text-emerald-200"
                                      : "border-navy-600/60 bg-navy-900 text-navy-200"
                                  }`}
                                >
                                  {t}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="font-mono text-[11px]">
                            {p.doi ? <a href={`https://doi.org/${p.doi}`} target="_blank" rel="noreferrer" className="text-blue-300 hover:underline">{p.doi}</a> : "—"}
                          </td>
                          <td className="text-navy-300">{p.journal || "—"}<div className="text-[10px] text-navy-400">{p.publisher}</div></td>
                          <td className="font-mono">{p.year || "—"}</td>
                          <td>
                            {p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-300 hover:underline">Open <ExternalLink className="h-3 w-3" /></a> : "—"}
                          </td>
                          <td>
                            <button
                              title="Remove paper"
                              onClick={() => setPapers((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-1 text-navy-400 hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 3. EXTRACT SCREENING */}
          {stage === "screening" && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 divide-y divide-navy-700/40 border-y border-navy-600/30 py-4 sm:grid-cols-4 sm:divide-y-0 sm:divide-x text-xs">
                <div className="sm:pr-5"><div className="text-navy-300">Collected</div><div className="mt-1 font-mono text-2xl font-semibold text-white">{papers.length}</div></div>
                <div className="sm:px-5"><div className="text-navy-300">Selected</div><div className="mt-1 font-mono text-2xl font-semibold text-emerald-300">{selectedPapers.length}</div></div>
                <div className="sm:px-5"><div className="text-navy-300">Excluded</div><div className="mt-1 font-mono text-2xl font-semibold text-rose-300">{excludedPapers.length}</div></div>
                <div className="sm:pl-5"><div className="text-navy-300">Pending</div><div className="mt-1 font-mono text-2xl font-semibold text-amber-300">{papers.length - selectedPapers.length - excludedPapers.length}</div></div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  {(["all", "selected", "excluded", "pending"] as const).map((f) => (
                    <button key={f} onClick={() => setScreenFilter(f)} className={`rounded-md px-2.5 py-1 text-xs capitalize ${screenFilter === f ? "bg-navy-800 text-white" : "text-navy-300 hover:bg-navy-900"}`}>{f}</button>
                  ))}
                </div>
                <button onClick={syncToReferenceXpert} className="sx-btn-navy text-xs py-1.5">Sync selected to ReferenceXpert</button>
              </div>

              <div className="divide-y divide-navy-700/40 border-t border-navy-600/30">
                {visiblePapers.length === 0 ? (
                  <p className="py-8 text-center text-xs text-navy-400">No records match this filter.</p>
                ) : visiblePapers.map((p) => {
                  const idx = papers.indexOf(p);
                  return (
                    <div key={idx} className="py-3.5 space-y-2 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-white">{idx + 1}. {p.title}</div>
                          <div className="text-[11px] text-navy-400 mt-0.5">{p.journal || "—"} · {p.year || "n.d."} · {p.doi || "No DOI"}</div>
                          {p.abstract && <p className="mt-1 text-navy-300 line-clamp-2">{p.abstract}</p>}
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          <button onClick={() => { const n = [...papers]; n[idx].decision = "selected"; setPapers(n); }} className={`rounded-md px-2.5 py-1 text-[11px] border ${p.decision === "selected" ? "border-emerald-400 bg-emerald-950/60 text-emerald-200" : "border-navy-600 text-navy-300"}`}>Select</button>
                          <button onClick={() => { const n = [...papers]; n[idx].decision = "excluded"; setPapers(n); }} className={`rounded-md px-2.5 py-1 text-[11px] border ${p.decision === "excluded" ? "border-rose-400 bg-rose-950/60 text-rose-200" : "border-navy-600 text-navy-300"}`}>Exclude</button>
                          <button onClick={() => { const n = [...papers]; n[idx].decision = "pending"; setPapers(n); }} className={`rounded-md px-2.5 py-1 text-[11px] border ${(!p.decision || p.decision === "pending") ? "border-amber-400 bg-amber-950/60 text-amber-200" : "border-navy-600 text-navy-300"}`}>Pending</button>
                        </div>
                      </div>
                      <input
                        className="sx-input py-1.5 text-xs"
                        placeholder="Justification / screening note (optional)..."
                        value={p.justification || ""}
                        onChange={(e) => { const n = [...papers]; n[idx].justification = e.target.value; setPapers(n); }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4. RESEARCH GAP & NOVELTY FINDER */}
          {stage === "gaps" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-navy-300">
                  Using <strong className="text-white">{selectedPapers.length || papers.length}</strong> paper(s). Generates <strong className="text-white">Identified Research Gaps</strong> and <strong className="text-white">Novelty Opportunities (Hypotheses)</strong> separately.
                  {gaps.mode && (
                    <span className="ml-2 rounded border border-navy-600/60 bg-navy-900 px-1.5 py-0.5 font-mono text-[10px] text-blue-300">
                      {gaps.mode}
                    </span>
                  )}
                </p>
                <button disabled={busy} onClick={runGapReport} className="sx-btn-primary text-xs">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  Generate Gaps &amp; Novelty
                </button>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="sx-label mb-0">Identified Research Gaps</label>
                    {gaps.identified_gaps && (
                      <button
                        type="button"
                        onClick={() => { navigator.clipboard.writeText(gaps.identified_gaps); flash("Copied Identified Research Gaps."); }}
                        className="inline-flex items-center gap-1 text-[11px] text-blue-300 hover:underline"
                      >
                        <Copy className="h-3 w-3" /> Copy
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={12}
                    className="sx-input text-xs leading-relaxed"
                    value={gaps.identified_gaps}
                    onChange={(e) => setGaps({ ...gaps, identified_gaps: e.target.value })}
                    placeholder="Evidence-backed limitations and unanswered questions..."
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="sx-label mb-0">Novelty Opportunities (Hypotheses)</label>
                    {gaps.novelty_opportunities && (
                      <button
                        type="button"
                        onClick={() => { navigator.clipboard.writeText(gaps.novelty_opportunities); flash("Copied Novelty Opportunities."); }}
                        className="inline-flex items-center gap-1 text-[11px] text-blue-300 hover:underline"
                      >
                        <Copy className="h-3 w-3" /> Copy
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={12}
                    className="sx-input text-xs leading-relaxed"
                    value={gaps.novelty_opportunities}
                    onChange={(e) => setGaps({ ...gaps, novelty_opportunities: e.target.value })}
                    placeholder="Potential novelty directions explicitly labeled as hypotheses until validated..."
                  />
                </div>
              </div>
            </div>
          )}

          {/* 5. TABLE OF CONTENTS GENERATOR */}
          {stage === "toc" && (
            <div className="space-y-6">
              {/* Auto-generate from research papers FIRST */}
              <div className="sx-card p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-white">Auto-Generate Table of Contents from Research Paper(s)</h2>
                    <p className="mt-0.5 text-xs text-navy-300">
                      Builds tailored headings from your review title, <strong className="text-white">{selectedPapers.length || papers.length}</strong> paper(s)
                      {(gaps.identified_gaps || gaps.novelty_opportunities) ? ", and your Research Gaps & Novelty notes." : "."}
                      {tocMode && (
                        <span className="ml-2 rounded border border-navy-600/60 bg-navy-900 px-1.5 py-0.5 font-mono text-[10px] text-blue-300">
                          {tocMode}
                        </span>
                      )}
                    </p>
                  </div>
                  <button disabled={busy} onClick={runTocGen} className="sx-btn-primary text-xs">
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    Generate TOC from Papers
                  </button>
                </div>

                {tocNote && (
                  <div className="rounded-lg border border-blue-500/30 bg-blue-950/25 px-3.5 py-2 text-xs text-blue-200">
                    {tocNote}
                  </div>
                )}

                <div className="space-y-2 border-t border-navy-600/30 pt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-navy-200">Generated Outline ({toc.length} sections)</span>
                    <button onClick={() => { setToc(DEFAULT_TOC); setTocMode(""); setTocNote(""); }} className="text-[11px] text-navy-400 hover:text-white">
                      Reset default
                    </button>
                  </div>
                  {toc.map((item, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <input className="sx-input py-1.5 text-xs flex-1" value={item} onChange={(e) => { const n = [...toc]; n[i] = e.target.value; setToc(n); }} />
                      <button title="Move up" onClick={() => { if (i === 0) return; const n = [...toc]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setToc(n); }} className="sx-btn-navy px-2 py-1.5 text-xs"><ArrowUp className="h-3.5 w-3.5" /></button>
                      <button title="Move down" onClick={() => { if (i === toc.length - 1) return; const n = [...toc]; [n[i], n[i + 1]] = [n[i + 1], n[i]]; setToc(n); }} className="sx-btn-navy px-2 py-1.5 text-xs"><ArrowDown className="h-3.5 w-3.5" /></button>
                      <button title="Remove section" onClick={() => setToc(toc.filter((_, idx) => idx !== i))} className="sx-btn-danger px-2 py-1.5 text-xs"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  ))}
                </div>

                <div className="pt-2">
                  <button onClick={() => { setTocApproved(true); saveProject(true); setStage("manuscript"); flash("Table of Contents approved."); }} className="sx-btn-primary text-xs">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Final Submit Table of Contents →
                  </button>
                </div>
              </div>

              {/* Manual additions & Section Library AT THE END */}
              <div className="sx-card p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-white">Manual Additions &amp; Section Library</h3>
                  <p className="mt-0.5 text-xs text-navy-300">Add a custom heading manually or append standard journal sections at the end.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    className="sx-input text-xs flex-1 min-w-[220px]"
                    placeholder="e.g. 6.2 Regulatory Framework for Nanocarriers"
                    value={manualHeading}
                    onChange={(e) => setManualHeading(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && manualHeading.trim()) {
                        setToc([...toc, manualHeading.trim()]);
                        setManualHeading("");
                      }
                    }}
                  />
                  <button
                    onClick={() => {
                      if (!manualHeading.trim()) return;
                      setToc([...toc, manualHeading.trim()]);
                      setManualHeading("");
                    }}
                    className="sx-btn-navy text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add manual heading
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 border-t border-navy-600/25 pt-3">
                  {SECTION_LIBRARY.map((s) => (
                    <button key={s} onClick={() => setToc([...toc, `${toc.length + 1}. ${s}`])} className="rounded-md border border-navy-600/50 bg-navy-900 px-2.5 py-1 text-[11px] text-navy-200 hover:border-blue-400 hover:text-white">
                      + {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 6. MANUSCRIPT WRITER */}
          {stage === "manuscript" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-navy-300">
                  <strong className="text-white">{toc.length}</strong> sections {tocApproved ? "(approved)" : "(draft)"} · Figures: <strong className="text-white">{figures.length}</strong> · Tables: <strong className="text-white">{tables.length}</strong>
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
                rows={16}
                className="sx-input text-sm leading-relaxed font-sans"
                placeholder="Click Generate Manuscript for an outline scaffold (or LLM-assisted draft grounded in your selected papers), or write directly here..."
                value={manuscript}
                onChange={(e) => setManuscript(e.target.value)}
              />

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="sx-card p-4 space-y-2">
                  <div className="text-xs font-medium text-white">Figures &amp; Tables Captions</div>
                  <div className="flex gap-2">
                    <input className="sx-input py-1.5 text-xs" placeholder="Caption (e.g. Fig 1. Solubility mechanism)" value={newCaption} onChange={(e) => setNewCaption(e.target.value)} />
                    <button onClick={() => { if (!newCaption.trim()) return; setFigures([...figures, `Figure ${figures.length + 1}: ${newCaption.trim()}`]); setNewCaption(""); }} className="sx-btn-navy px-2.5 py-1 text-xs">+ Fig</button>
                    <button onClick={() => { if (!newCaption.trim()) return; setTables([...tables, `Table ${tables.length + 1}: ${newCaption.trim()}`]); setNewCaption(""); }} className="sx-btn-navy px-2.5 py-1 text-xs">+ Table</button>
                  </div>
                  {[...figures, ...tables].map((c, i) => <div key={i} className="text-[11px] text-navy-200">{c}</div>)}
                </div>
                <div className="sx-card p-4 text-xs text-navy-300 space-y-1">
                  <div className="font-medium text-white">Approved sections</div>
                  <ol className="list-decimal pl-5 space-y-0.5 max-h-36 overflow-y-auto">
                    {toc.map((s, i) => <li key={i}>{s}</li>)}
                  </ol>
                </div>
              </div>
            </div>
          )}

          {/* 7. DIAGRAM GENERATOR */}
          {stage === "diagram" && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="sx-card p-5 space-y-4">
                <h2 className="text-sm font-semibold text-white">Upload Reference Diagram (Optional)</h2>
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-navy-500/70 bg-navy-950/60 p-6 text-center text-xs hover:border-blue-400">
                  <Upload className="h-6 w-6 text-blue-300 mb-2" />
                  <span className="font-medium text-white">{diagramFileName || "Choose PNG, JPG, or JPEG reference"}</span>
                  <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setDiagramFileName(f.name);
                    setDiagramPreviewUrl(URL.createObjectURL(f));
                  }} />
                </label>
                {diagramPreviewUrl && <img src={diagramPreviewUrl} alt="Reference preview" className="max-h-52 rounded-lg border border-navy-600/40 mx-auto" />}

                <div>
                  <label className="sx-label">Original Flowchart Steps (use -&gt; between steps)</label>
                  <textarea rows={3} className="sx-input text-xs" value={diagramInstructions} onChange={(e) => setDiagramInstructions(e.target.value)} />
                  <button
                    onClick={() => {
                      const parts = diagramInstructions.split(/->|→|\n/).map((x) => x.trim()).filter(Boolean);
                      if (parts.length) setDiagramNodes(parts.slice(0, 8));
                    }}
                    className="sx-btn-navy mt-2 text-xs"
                  >
                    Create Original Diagram Concept
                  </button>
                </div>
                <p className="text-[11px] text-navy-400">
                  Only upload reference images you have permission to adapt. Output is an original vector redraw, not a copied template.
                </p>
              </div>

              <div className="sx-card p-5 space-y-4 overflow-x-auto">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-white">Output Options</h2>
                  <div className="flex gap-1.5">
                    <button onClick={() => svgRef.current && exportSvgElementToPng(svgRef.current, "review-diagram.png")} className="sx-btn-primary px-2.5 py-1 text-xs">PNG</button>
                    <button onClick={() => { if (!svgRef.current) return; const blob = new Blob([new XMLSerializer().serializeToString(svgRef.current)], { type: "image/svg+xml" }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "review-diagram.svg"; a.click(); }} className="sx-btn-navy px-2.5 py-1 text-xs">SVG</button>
                    <button onClick={() => { setFigures([...figures, `Figure ${figures.length + 1}: ${diagramNodes.join(" → ")}`]); flash("Diagram caption added to Manuscript Writer."); }} className="sx-btn-navy px-2.5 py-1 text-xs">Add to Manuscript</button>
                  </div>
                </div>
                <svg ref={svgRef} viewBox={`0 0 ${diagW} 200`} className="w-full min-w-[520px] rounded-xl bg-navy-950 border border-navy-600/40">
                  <defs>
                    <marker id="rw-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                      <path d="M 0 0 L 10 5 L 0 10 z" fill="#60a5fa" />
                    </marker>
                  </defs>
                  {diagramNodes.map((label, i) => {
                    const x = 24 + i * 185;
                    return (
                      <g key={i}>
                        <rect x={x} y={64} width={150} height={68} rx={10} fill="#111e35" stroke="#3b82f6" strokeWidth="2" />
                        <text x={x + 75} y={102} textAnchor="middle" fill="#eef3fa" fontSize="11" fontWeight="600">{label.slice(0, 22)}</text>
                        {i < diagramNodes.length - 1 && <line x1={x + 150} y1={98} x2={x + 183} y2={98} stroke="#60a5fa" strokeWidth="2" markerEnd="url(#rw-arr)" />}
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
          )}

          {/* 8. REFERENCE MANAGER */}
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

          {/* 9. TRUST REPORT */}
          {stage === "trust" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-navy-300">Paragraph-level traceability mapping manuscript claims, figures, tables, flowcharts &amp; references.</p>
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

          {/* 10. AI PLAGIARISM CHECKER */}
          {stage === "plagiarism" && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className="sx-card p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-white">Manuscript Text (or Upload)</h2>
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-navy-600 bg-navy-900 px-3 py-1.5 text-xs text-navy-200 hover:border-blue-400">
                    <Upload className="h-3.5 w-3.5" /> {plagFileName || "Upload TXT / PDF / DOCX"}
                    <input type="file" accept=".txt,.md,.pdf,.docx" className="hidden" onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setPlagFileName(f.name);
                      if (f.name.endsWith(".txt") || f.name.endsWith(".md")) {
                        setPlagText(await f.text());
                      } else {
                        const fd = new FormData();
                        fd.append("file", f);
                        const r = await apiFetch<any>("/review-writing/references/extract", { method: "POST", body: fd });
                        setPlagText(r.extracted_text_preview || "");
                      }
                    }} />
                  </label>
                  <textarea rows={6} className="sx-input text-xs" placeholder="Leave blank to check your current Manuscript Writer text, or paste here..." value={plagText} onChange={(e) => setPlagText(e.target.value)} />
                  <div className="flex flex-wrap gap-4 text-xs text-navy-200">
                    <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={excludeQuotes} onChange={(e) => setExcludeQuotes(e.target.checked)} /> Exclude quotations</label>
                    <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={excludeBib} onChange={(e) => setExcludeBib(e.target.checked)} /> Exclude bibliography</label>
                  </div>
                </div>

                <div className="sx-card p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-white">Optional Comparison Source Text</h2>
                  <textarea rows={8} className="sx-input text-xs" placeholder="Paste any reference passage to compare exact 5-gram & cosine overlap (selected paper abstracts are included automatically)..." value={plagSourceText} onChange={(e) => setPlagSourceText(e.target.value)} />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button disabled={busy} onClick={runPlagCheck} className="sx-btn-primary text-xs">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldAlert className="h-3.5 w-3.5" />}
                  Start Similarity &amp; AI Assessment
                </button>
                {plagRes && (
                  <button
                    onClick={() => downloadBlob("/modules/ai-plag/export-pdf", "review-similarity-report.pdf", {
                      method: "POST",
                      body: JSON.stringify({
                        text: cleanTextForPlag(plagText || manuscript),
                        sources: plagSourceText.trim() ? [{ label: "Pasted source", text: plagSourceText.trim() }] : [],
                        ngram_size: 5,
                      }),
                    })}
                    className="sx-btn-navy text-xs"
                  >
                    <Download className="h-3.5 w-3.5" /> Download PDF Report
                  </button>
                )}
              </div>

              {plagRes && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sx-card p-4"><div className="text-xs text-navy-300">Local 5-gram Similarity</div><div className="mt-1 font-mono text-2xl font-semibold text-emerald-300">{plagRes.similarity_analysis.max_ngram_overlap_pct !== null ? `${plagRes.similarity_analysis.max_ngram_overlap_pct}%` : "No source"}</div></div>
                    <div className="sx-card p-4"><div className="text-xs text-navy-300">Heuristic Style Uniformity</div><div className="mt-1 font-mono text-2xl font-semibold text-amber-300">{plagRes.metrics.style_uniformity_index}/100</div></div>
                    <div className="sx-card p-4"><div className="text-xs text-navy-300">Sources Compared</div><div className="mt-1 font-mono text-2xl font-semibold text-white">{plagRes.similarity_analysis.sources_compared}</div></div>
                  </div>
                  <p className="text-xs text-navy-400">{plagRes.disclaimer}</p>
                </div>
              )}
            </div>
          )}
        </div>
      </SubscriptionGate>
    </DashboardShell>
  );
}
