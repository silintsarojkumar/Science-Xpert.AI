"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FilePlus2,
  GitBranch,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { SubscriptionGate } from "@/components/SubscriptionGate";
import { useShree } from "@/contexts/ShreeContext";
import { apiFetch, formatDateTime } from "@/lib/api";

interface DiagramNode {
  id: string;
  label: string;
  kind: "start" | "process" | "decision" | "output";
}

interface GeneratedImageItem {
  title: string;
  dataUrl: string;
  provider: string;
  model: string;
  width: number;
  height: number;
  seed: number;
  enhanced_prompt: string;
  mime_type: string;
}

const KIND_COLOR: Record<string, string> = {
  start: "#06b6d4",
  process: "#3b82f6",
  decision: "#f59e0b",
  output: "#10b981",
};

const QUICK_PROMPTS = [
  {
    label: "Lipid Nanoparticle",
    title: "Solid Lipid Nanoparticle Structure",
    prompt: "Cross-section scientific illustration of a spherical solid lipid nanoparticle encapsulating hydrophobic drug molecules inside a lipid core with PEGylated surface ligands, crisp textbook style, clean vector colors.",
    style: "Molecular / Nanocarrier",
  },
  {
    label: "Cyclodextrin Complex",
    title: "Cyclodextrin Host-Guest Inclusion Complex",
    prompt: "Scientific illustration showing a truncated cone beta-cyclodextrin molecule binding a lipophilic drug molecule inside its hydrophobic cavity, before and after host-guest complexation enhancing aqueous solubility.",
    style: "Molecular / Nanocarrier",
  },
  {
    label: "Graphical Abstract",
    title: "Targeted Cancer Nanomedicine Graphical Abstract",
    prompt: "Clean three-panel horizontal graphical abstract: polymer nanoparticle self-assembly, intravenous circulation with EPR tumor targeting, and controlled intracellular drug release inside a cancer cell.",
    style: "Graphical Abstract",
  },
  {
    label: "Drug Release Mechanism",
    title: "pH-Responsive Drug Release Mechanism",
    prompt: "Biomedical illustration comparing neutral physiological pH 7.4 (stable intact nanocarrier) with acidic tumor microenvironment pH 5.5 (swelling and rapid drug release near cell membrane).",
    style: "Cellular Mechanism",
  },
  {
    label: "UV / HPLC Lab Setup",
    title: "Pharmaceutical Analytical HPLC Workflow",
    prompt: "Clean scientific illustration of a modern laboratory bench setup showing solvent reservoir, HPLC pump, injector vial, analytical column, UV detector, and chromatogram screen output.",
    style: "Lab Setup / Process",
  },
];

export default function DiagramXpertPage() {
  const { setContextData } = useShree();
  const svgRef = useRef<SVGSVGElement>(null);

  const [mode, setMode] = useState<"image" | "kroki" | "flowchart">("image");

  // Kroki.io Vector Diagram Studio State
  const KROKI_TEMPLATES: Record<string, { label: string; code: string }> = {
    mermaid: {
      label: "Mermaid (Flow / Mindmap / Sequence)",
      code:
        "flowchart LR\n" +
        "  A[API + Lipid Phase] --> B[Hot Homogenization]\n" +
        "  B --> C{Size < 200 nm?}\n" +
        "  C -- Yes --> D[Lyophilization]\n" +
        "  C -- No --> B\n" +
        "  D --> E[Characterization & Assay]",
    },
    graphviz: {
      label: "Graphviz (DOT)",
      code:
        "digraph G {\n" +
        "  rankdir=LR;\n" +
        "  node [shape=box, style=\"rounded,filled\", fillcolor=\"#e0f2fe\", color=\"#0284c7\", fontname=\"Arial\"];\n" +
        "  Drug -> HSP_Screening -> Solvent_Selection -> Nanoparticle_Prep -> UV_Validation;\n" +
        "}",
    },
    plantuml: {
      label: "PlantUML (Sequence / Activity)",
      code:
        "@startuml\n" +
        "participant Researcher\n" +
        "participant \"UV-Vis Spectrophotometer\" as UV\n" +
        "participant \"DilutionXpert\" as DX\n" +
        "Researcher -> UV : Measure 2-10 ug/mL triplicates\n" +
        "UV --> Researcher : Absorbance readings\n" +
        "Researcher -> DX : Regression + ICH Q2(R2) Validation\n" +
        "DX --> Researcher : R2, Accuracy, LOD/LOQ Report\n" +
        "@enduml",
    },
    d2: {
      label: "D2 (Modern Architecture)",
      code:
        "direction: right\n" +
        "drug: Poorly Soluble API\n" +
        "poly: Carrier Polymer\n" +
        "hsp: HSP Compatibility (Ra < 4)\n" +
        "asd: Amorphous Solid Dispersion\n" +
        "drug -> hsp\n" +
        "poly -> hsp\n" +
        "hsp -> asd: Enhanced Solubility",
    },
    blockdiag: {
      label: "BlockDiag",
      code:
        "blockdiag {\n" +
        "  Weighing -> Dissolution -> Homogenization -> Filtration -> Characterization;\n" +
        "}",
    },
    seqdiag: {
      label: "SeqDiag",
      code:
        "seqdiag {\n" +
        "  User -> Backend -> Kroki -> User;\n" +
        "}",
    },
    nomnoml: {
      label: "Nomnoml",
      code:
        "[Drug] -> [Polymer]\n[Polymer] -> [Nanoparticle]\n[Nanoparticle] -> [Drug Release]",
    },
    pikchr: {
      label: "Pikchr",
      code:
        "arrow right 200% \"HSP\"\nbox rad 10px \"Polymer\"\narrow\nbox rad 10px \"Solvent\"",
    },
    svgbob: {
      label: "Svgbob (ASCII → SVG)",
      code:
        "+------+    +-----------+    +---------+\n" +
        "| Drug |--->|  Polymer  |--->|   SLN   |\n" +
        "+------+    +-----------+    +---------+",
    },
  };
  const [krokiType, setKrokiType] = useState("mermaid");
  const [krokiSource, setKrokiSource] = useState(KROKI_TEMPLATES.mermaid.code);
  const [krokiAiPrompt, setKrokiAiPrompt] = useState("Solid lipid nanoparticle preparation, particle size screening, lyophilization, and in-vitro release study.");
  const [krokiSvgDataUrl, setKrokiSvgDataUrl] = useState<string | null>(null);
  const [krokiBg, setKrokiBg] = useState<"white" | "dark">("white");
  const [krokiBusy, setKrokiBusy] = useState(false);

  const renderKroki = async (fmt: "svg" | "png" = "svg", overrideCode?: string, overrideType?: string) => {
    const src = (overrideCode ?? krokiSource).trim();
    const dt = overrideType ?? krokiType;
    if (!src) { flash("", "Enter diagram code first."); return; }
    setKrokiBusy(true);
    setErr("");
    try {
      const res = await apiFetch<any>("/review-writing/diagram/kroki-render", {
        method: "POST",
        body: JSON.stringify({ diagram_type: dt, source: src, output_format: fmt }),
      });
      const dataUrl = `data:${res.mime_type};base64,${res.base64}`;
      if (fmt === "svg") {
        setKrokiSvgDataUrl(dataUrl);
        flash(`Rendered crisp vector SVG via Kroki.io (${(res.size_bytes / 1024).toFixed(1)} KB).`);
      } else {
        const a = document.createElement("a");
        a.href = dataUrl;
        a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "diagram"}-${dt}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        flash("Downloaded high-res PNG from Kroki.io.");
      }
    } catch (e: any) {
      flash("", e?.message || "Kroki rendering failed.");
    } finally {
      setKrokiBusy(false);
    }
  };

  const draftKrokiWithAi = async () => {
    if (!krokiAiPrompt.trim()) return;
    setKrokiBusy(true);
    setErr("");
    try {
      const res = await apiFetch<any>("/review-writing/diagram/kroki-ai-draft", {
        method: "POST",
        body: JSON.stringify({ title, prompt: krokiAiPrompt, diagram_type: krokiType }),
      });
      setKrokiSource(res.source);
      flash(res.note || "Diagram code drafted.");
      await renderKroki("svg", res.source, krokiType);
    } catch (e: any) {
      flash("", e?.message || "Could not draft diagram code.");
    } finally {
      setKrokiBusy(false);
    }
  };
  const [diagramId, setDiagramId] = useState<number | null>(null);
  const [savedDiagrams, setSavedDiagrams] = useState<any[]>([]);
  const [title, setTitle] = useState("Solid Lipid Nanoparticle Structure");

  // AI Scientific Image Generator State
  const [imgStatus, setImgStatus] = useState<{ provider: string; model: string; ready: boolean } | null>(null);
  const [imgPrompt, setImgPrompt] = useState(QUICK_PROMPTS[0].prompt);
  const [diagramStyle, setDiagramStyle] = useState("Molecular / Nanocarrier");
  const [background, setBackground] = useState("White journal background");
  const [aspectRatio, setAspectRatio] = useState("16:9");
  const [refContext, setRefContext] = useState("");
  const [generated, setGenerated] = useState<GeneratedImageItem | null>(null);
  const [history, setHistory] = useState<GeneratedImageItem[]>([]);
  const [showEnhancedPrompt, setShowEnhancedPrompt] = useState(false);

  // Reference image upload (PNG / JPG / JPEG)
  const [refImageUrl, setRefImageUrl] = useState<string | null>(null);
  const [refImageName, setRefImageName] = useState("");
  const [dragActive, setDragActive] = useState(false);

  // Flowchart State (Preserved)
  const [instructions, setInstructions] = useState(
    "API & Polymer Weighing -> Solvent Selection (DrugXpert) -> RED < 1.0? -> Nanoparticle Preparation -> UV Validation & Assay"
  );
  const [orientation, setOrientation] = useState<"vertical" | "horizontal">("horizontal");
  const [canvasTheme, setCanvasTheme] = useState<"navy" | "journal-light">("navy");
  const [nodes, setNodes] = useState<DiagramNode[]>([
    { id: "n1", label: "API & Polymer Weighing", kind: "start" },
    { id: "n2", label: "HSP Solvent Screening", kind: "process" },
    { id: "n3", label: "RED < 1.0?", kind: "decision" },
    { id: "n4", label: "Film / Nanoparticle Prep", kind: "process" },
    { id: "n5", label: "UV Validation & Assay", kind: "output" },
  ]);

  // Add to Manuscript picker
  const [manuscriptProjects, setManuscriptProjects] = useState<any[]>([]);
  const [targetProject, setTargetProject] = useState("");
  const [captionText, setCaptionText] = useState("");

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const flash = (ok: string, error = "") => {
    setMsg(ok);
    setErr(error);
  };

  const loadSaved = () => {
    apiFetch<any[]>("/modules/documents/diagram-xpert").then(setSavedDiagrams).catch(() => {});
  };

  const loadManuscriptProjects = async () => {
    const mods = [
      { slug: "review-writing-xpert", label: "ReviewWritingXpert" },
      { slug: "research-writing-xpert", label: "ResearchWritingXpert" },
      { slug: "book-chapter-writing-xpert", label: "Book Chapter" },
      { slug: "thesis-writing-xpert", label: "ThesisWritingXpert" },
    ];
    const all: any[] = [];
    for (const m of mods) {
      try {
        const rows = await apiFetch<any[]>(`/modules/documents/${m.slug}`);
        rows.forEach((r) => all.push({ ...r, module_slug: m.slug, module_label: m.label }));
      } catch {
        // skip
      }
    }
    setManuscriptProjects(all);
    if (all.length > 0 && !targetProject) setTargetProject(`${all[0].module_slug}:${all[0].id}`);
  };

  useEffect(() => {
    apiFetch<any>("/review-writing/diagram/image-status").then(setImgStatus).catch(() => {});
    loadSaved();
    loadManuscriptProjects();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setContextData({ diagram_title: title, mode, diagramStyle, nodes_count: nodes.length });
    setCaptionText(
      mode === "image"
        ? `Figure: ${title} (${diagramStyle} illustration)`
        : `Figure: ${title} — ${nodes.map((n) => n.label).join(" → ")}`
    );
  }, [title, mode, diagramStyle, nodes, setContextData]);

  const handleReferenceFile = (file: File | null | undefined) => {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/jpg"].includes(file.type)) {
      flash("", "Upload a PNG, JPG, or JPEG reference image.");
      return;
    }
    if (refImageUrl) URL.revokeObjectURL(refImageUrl);
    setRefImageName(file.name);
    setRefImageUrl(URL.createObjectURL(file));
    flash(`Reference image "${file.name}" attached for visual guidance.`);
  };

  const generateScientificImage = async (newSeed?: number) => {
    if (!imgPrompt.trim() || imgPrompt.trim().length < 5) {
      flash("", "Describe the scientific image you want to generate.");
      return;
    }
    setBusy(true);
    flash("", "");
    try {
      const res = await apiFetch<any>("/review-writing/diagram/generate-image", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim() || "Scientific Illustration",
          prompt: imgPrompt.trim(),
          diagram_style: diagramStyle,
          background,
          aspect_ratio: aspectRatio,
          reference_context: refContext.trim(),
          seed: newSeed ?? null,
        }),
      });
      const item: GeneratedImageItem = {
        title: title.trim() || "Scientific Illustration",
        dataUrl: `data:${res.mime_type};base64,${res.image_base64}`,
        provider: res.provider,
        model: res.model,
        width: res.width,
        height: res.height,
        seed: res.seed,
        enhanced_prompt: res.enhanced_prompt,
        mime_type: res.mime_type,
      };
      setGenerated(item);
      setHistory((prev) => [item, ...prev].slice(0, 6));
      flash(`Generated high-resolution scientific image (${res.width}×${res.height}px via ${res.provider}).`);
    } catch (e: any) {
      flash("", e.message);
    } finally {
      setBusy(false);
    }
  };

  const downloadGeneratedAs = (fmt: "png" | "jpeg") => {
    if (!generated) return;
    const img = new window.Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth || generated.width;
      canvas.height = img.naturalHeight || generated.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = background.toLowerCase().includes("navy") ? "#060b16" : "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      canvas.toBlob(
        (blob) => {
          if (!blob) return;
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          const slug = generated.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "scientific-image";
          a.download = `${slug}.${fmt === "jpeg" ? "jpg" : "png"}`;
          a.click();
          flash(`Downloaded ${fmt.toUpperCase()} (${canvas.width}×${canvas.height}px).`);
        },
        fmt === "jpeg" ? "image/jpeg" : "image/png",
        0.96
      );
    };
    img.src = generated.dataUrl;
  };

  const saveImagePromptToDb = async () => {
    try {
      await apiFetch("/modules/documents", {
        method: "POST",
        body: JSON.stringify({
          module_name: "diagram-xpert",
          title: title.trim() || "Scientific Image",
          doc_type: "ai_image",
          content_json: {
            mode: "image",
            prompt: imgPrompt,
            diagramStyle,
            background,
            aspectRatio,
            enhanced_prompt: generated?.enhanced_prompt || "",
            seed: generated?.seed || null,
          },
        }),
      });
      flash("Image prompt & settings saved to database.");
      loadSaved();
    } catch (e: any) {
      flash("", e.message);
    }
  };

  const createScientificDiagram = async () => {
    if (!instructions.trim()) {
      flash("", "Describe the scientific mechanism, labels, arrows, or workflow steps first.");
      return;
    }
    setBusy(true);
    flash("", "");
    try {
      const res = await apiFetch<any>("/review-writing/diagram/concept", {
        method: "POST",
        body: JSON.stringify({ title, instructions }),
      });
      if (Array.isArray(res.nodes) && res.nodes.length > 0) {
        setNodes(res.nodes);
        flash(`Original flowchart concept created (${res.nodes.length} steps).`);
      }
    } catch (e: any) {
      flash("", e.message);
    } finally {
      setBusy(false);
    }
  };

  const saveFlowchart = async () => {
    const payload = {
      module_name: "diagram-xpert",
      title: title.trim() || "Scientific Diagram",
      doc_type: "diagram",
      content_json: { mode: "flowchart", instructions, orientation, canvasTheme, nodes, refImageName },
    };
    try {
      if (diagramId) {
        await apiFetch(`/modules/documents/${diagramId}`, { method: "PUT", body: JSON.stringify(payload) });
      } else {
        const res = await apiFetch<any>("/modules/documents", { method: "POST", body: JSON.stringify(payload) });
        setDiagramId(res.id);
      }
      flash("Flowchart saved to database.");
      loadSaved();
    } catch (e: any) {
      flash("", e.message);
    }
  };

  const exportSvgRaster = (format: "png" | "jpeg", scale = 3) => {
    if (!svgRef.current) return;
    const svgEl = svgRef.current;
    const xml = new XMLSerializer().serializeToString(svgEl);
    const vb = svgEl.viewBox.baseVal;
    const w = vb.width || 800;
    const h = vb.height || 300;
    const canvas = document.createElement("canvas");
    canvas.width = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const img = new window.Image();
    const url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }));
    img.onload = () => {
      ctx.fillStyle = canvasTheme === "journal-light" ? "#ffffff" : "#060b16";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(
        (blob) => {
          if (!blob) return;
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "diagram";
          a.download = `${slug}-${scale}x.${format === "jpeg" ? "jpg" : "png"}`;
          a.click();
          flash(`Exported high-res flowchart ${format.toUpperCase()}.`);
        },
        format === "jpeg" ? "image/jpeg" : "image/png",
        0.95
      );
    };
    img.src = url;
  };

  const exportSvg = () => {
    if (!svgRef.current) return;
    const blob = new Blob([new XMLSerializer().serializeToString(svgRef.current)], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "diagram"}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportEditableJson = () => {
    const blob = new Blob([JSON.stringify({ title, instructions, orientation, canvasTheme, nodes }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "diagram"}.diagram.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const addToManuscript = async () => {
    if (!targetProject) {
      await navigator.clipboard.writeText(captionText);
      flash("No saved writing project yet — figure caption copied to clipboard!");
      return;
    }
    const [modSlug, idStr] = targetProject.split(":");
    const proj = manuscriptProjects.find((p) => p.module_slug === modSlug && String(p.id) === idStr);
    if (!proj) return;
    try {
      const content = { ...(proj.content_json || {}) };
      const figs = Array.isArray(content.figures) ? [...content.figures] : [];
      const line = `Figure ${figs.length + 1}: ${title}${mode === "image" ? ` (${diagramStyle})` : ` — ${nodes.map((n) => n.label).join(" → ")}`}`;
      figs.push(line);
      content.figures = figs;
      await apiFetch(`/modules/documents/${proj.id}`, {
        method: "PUT",
        body: JSON.stringify({
          module_name: modSlug,
          title: proj.title,
          doc_type: proj.doc_type,
          content_json: content,
        }),
      });
      await navigator.clipboard.writeText(line);
      flash(`Added Figure ${figs.length} to "${proj.title}" (${proj.module_label}) and copied caption!`);
      loadManuscriptProjects();
    } catch (e: any) {
      flash("", e.message);
    }
  };

  const isLight = canvasTheme === "journal-light";
  const bgSvg = isLight ? "#ffffff" : "#060b16";
  const boxFill = isLight ? "#f8fafc" : "#0e1b3d";
  const textMain = isLight ? "#0f172a" : "#ffffff";
  const titleMain = isLight ? "#0f172a" : "#eef3fe";
  const arrowClr = isLight ? "#1d4ed8" : "#22d3ee";
  const W = orientation === "horizontal" ? Math.max(780, nodes.length * 210 + 40) : 540;
  const H = orientation === "horizontal" ? 250 : Math.max(280, nodes.length * 100 + 68);

  return (
    <DashboardShell featureSlug="diagram-xpert">
      <SubscriptionGate>
        <div className="space-y-6">
          {/* Header + Mode Switch */}
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-navy-600/30 pb-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-white flex items-center gap-2">
                <Sparkles className="h-6 w-6 text-blue-300" /> DiagramXpert
              </h1>
              <p className="mt-1 text-sm text-navy-300">
                Generate publication-grade <strong className="text-white">AI scientific illustrations</strong> (nanocarriers, molecular complexes, graphical abstracts, mechanisms) — plus editable vector flowcharts.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {imgStatus && mode === "image" && (
                <span className="rounded-full border border-navy-600/60 bg-navy-900 px-3 py-1 text-[11px] text-navy-200">
                  Engine:{" "}
                  <strong className={imgStatus.ready ? "text-emerald-300" : "text-amber-300"}>
                    {imgStatus.provider === "pollinations_free"
                      ? "Flux (Free)"
                      : imgStatus.provider === "cloudflare"
                      ? "Cloudflare Workers AI"
                      : imgStatus.provider}
                  </strong>
                  {!imgStatus.ready && " (key needed in Admin)"}
                </span>
              )}
              <div className="flex flex-wrap gap-1 rounded-lg bg-navy-900 p-1 border border-navy-700/60 text-xs">
                <button onClick={() => setMode("image")} className={`rounded-md px-3 py-1.5 font-medium inline-flex items-center gap-1.5 ${mode === "image" ? "bg-blue-600/30 text-white border border-blue-400/40" : "text-navy-300 hover:text-white"}`}>
                  <ImageIcon className="h-3.5 w-3.5" /> AI Image Generator
                </button>
                <button onClick={() => setMode("kroki")} className={`rounded-md px-3 py-1.5 font-medium inline-flex items-center gap-1.5 ${mode === "kroki" ? "bg-cyan-600/30 text-cyan-100 border border-cyan-400/50" : "text-navy-300 hover:text-white"}`}>
                  <FileCode2 className="h-3.5 w-3.5" /> Kroki Studio
                  <span className="rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] font-semibold text-emerald-300">Free</span>
                </button>
                <button onClick={() => setMode("flowchart")} className={`rounded-md px-3 py-1.5 font-medium inline-flex items-center gap-1.5 ${mode === "flowchart" ? "bg-blue-600/30 text-white border border-blue-400/40" : "text-navy-300 hover:text-white"}`}>
                  <GitBranch className="h-3.5 w-3.5" /> Editable Flowchart
                </button>
              </div>
            </div>
          </div>

          {msg && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-4 py-2 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" /> {msg}
            </div>
          )}
          {err && <div className="rounded-lg border border-rose-500/35 bg-rose-950/40 px-4 py-2 text-xs text-rose-200">{err}</div>}

          {/* ===== MODE 1: AI SCIENTIFIC IMAGE GENERATOR (DEFAULT) ===== */}
          {mode === "image" && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
              {/* Left Prompt Studio */}
              <div className="lg:col-span-2 space-y-4">
                <div className="sx-card-3d p-5 space-y-4">
                  <div>
                    <label className="sx-label">Figure / Image Title</label>
                    <input className="sx-input text-xs" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Solid Lipid Nanoparticle Structure" />
                  </div>

                  <div>
                    <label className="sx-label">Scientific Illustration Description (Prompt)</label>
                    <textarea
                      rows={5}
                      className="sx-input text-xs leading-relaxed"
                      value={imgPrompt}
                      onChange={(e) => setImgPrompt(e.target.value)}
                      placeholder="Describe the biological mechanism, molecules, nanocarrier layers, arrows, panels, colors, and composition..."
                    />
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {QUICK_PROMPTS.map((qp) => (
                        <button
                          key={qp.label}
                          type="button"
                          onClick={() => { setTitle(qp.title); setImgPrompt(qp.prompt); setDiagramStyle(qp.style); }}
                          className="rounded-md border border-navy-600/60 bg-navy-900 px-2 py-1 text-[10px] text-navy-200 hover:border-blue-400 hover:text-white"
                        >
                          {qp.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="sx-label">Illustration Style</label>
                      <select className="sx-input text-xs" value={diagramStyle} onChange={(e) => setDiagramStyle(e.target.value)}>
                        <option>Graphical Abstract</option>
                        <option>Molecular / Nanocarrier</option>
                        <option>Cellular Mechanism</option>
                        <option>Lab Setup / Process</option>
                        <option>Clean Journal Vector</option>
                        <option>3D Scientific Render</option>
                      </select>
                    </div>
                    <div>
                      <label className="sx-label">Aspect Ratio</label>
                      <select className="sx-input text-xs" value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)}>
                        <option value="16:9">16:9 Wide (Graphical Abstract)</option>
                        <option value="4:3">4:3 Standard Figure</option>
                        <option value="1:1">1:1 Square</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="sx-label">Background</label>
                      <select className="sx-input text-xs" value={background} onChange={(e) => setBackground(e.target.value)}>
                        <option>White journal background</option>
                        <option>Clean light laboratory background</option>
                        <option>Dark Navy presentation background</option>
                      </select>
                    </div>
                  </div>

                  <button
                    disabled={busy}
                    onClick={() => generateScientificImage()}
                    className="sx-btn-primary w-full py-2.5 text-xs"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    {busy ? "Generating Scientific Image..." : "Generate Scientific Image"}
                  </button>
                </div>

                {/* Optional Reference Image Upload */}
                <div className="sx-card p-4 space-y-3">
                  <div className="text-xs font-semibold text-white">Optional Reference Image</div>
                  <div
                    onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                      handleReferenceFile(e.dataTransfer.files?.[0]);
                    }}
                    className={`rounded-lg border border-dashed p-3 text-center text-[11px] ${dragActive ? "border-blue-400 bg-blue-950/30" : "border-navy-600/70 bg-navy-950/50"}`}
                  >
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-blue-300 hover:underline">
                      <Upload className="h-3.5 w-3.5" /> {refImageName || "Upload PNG/JPG reference (optional)"}
                      <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => handleReferenceFile(e.target.files?.[0])} />
                    </label>
                    {refImageUrl && (
                      <div className="mt-2">
                        <img src={refImageUrl} alt="Ref preview" className="max-h-28 mx-auto rounded" />
                        <button onClick={() => { URL.revokeObjectURL(refImageUrl); setRefImageUrl(null); setRefImageName(""); }} className="mt-1 text-[10px] text-rose-300 hover:underline">Remove</button>
                      </div>
                    )}
                  </div>
                  <input
                    className="sx-input text-xs"
                    placeholder="Extra adaptation notes (colors, layout, corrections)..."
                    value={refContext}
                    onChange={(e) => setRefContext(e.target.value)}
                  />
                  <p className="text-[10px] text-navy-400">
                    Reference image stays local for your visual guidance; output is always an original generated scientific illustration.
                  </p>
                </div>
              </div>

              {/* Right Generated Image Viewer */}
              <div className="lg:col-span-3 space-y-4">
                <div className="sx-card p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-white">Generated Scientific Image</h2>
                      {generated && (
                        <p className="text-[11px] text-navy-400">
                          {generated.width}×{generated.height}px · {generated.provider} ({generated.model}) · Seed {generated.seed}
                        </p>
                      )}
                    </div>
                    {generated && (
                      <div className="flex flex-wrap gap-1.5">
                        <button disabled={busy} onClick={() => generateScientificImage(Math.floor(Math.random() * 999999))} className="sx-btn-navy px-2.5 py-1.5 text-[11px]">
                          <RefreshCw className="h-3 w-3" /> Variation
                        </button>
                        <button onClick={() => downloadGeneratedAs("jpeg")} className="sx-btn-navy px-2.5 py-1.5 text-[11px]">
                          <Download className="h-3 w-3" /> JPG
                        </button>
                        <button onClick={() => downloadGeneratedAs("png")} className="sx-btn-primary px-2.5 py-1.5 text-[11px]">
                          <Download className="h-3 w-3" /> PNG
                        </button>
                        <button onClick={saveImagePromptToDb} className="sx-btn-navy px-2.5 py-1.5 text-[11px]">
                          <Save className="h-3 w-3" /> Save
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="min-h-[340px] flex items-center justify-center rounded-xl border border-navy-600/40 bg-navy-950/75 p-4 overflow-hidden">
                    {busy ? (
                      <div className="text-center space-y-3">
                        <Loader2 className="h-10 w-10 animate-spin text-blue-300 mx-auto" />
                        <div className="text-xs text-navy-200">Rendering scientific illustration... (usually 5–15 seconds)</div>
                      </div>
                    ) : generated ? (
                      <img src={generated.dataUrl} alt={generated.title} className="max-h-[520px] w-auto rounded-lg shadow-lg" />
                    ) : (
                      <div className="text-center space-y-2 max-w-sm">
                        <ImageIcon className="h-12 w-12 text-navy-500 mx-auto" />
                        <div className="text-sm font-medium text-white">Ready to generate your scientific image</div>
                        <p className="text-xs text-navy-400">
                          Choose a quick pharma template on the left or write your own description, then click <strong className="text-navy-200">Generate Scientific Image</strong>.
                        </p>
                      </div>
                    )}
                  </div>

                  {generated && (
                    <div className="space-y-3 border-t border-navy-600/30 pt-3">
                      <button onClick={() => setShowEnhancedPrompt(!showEnhancedPrompt)} className="text-[11px] text-blue-300 hover:underline">
                        {showEnhancedPrompt ? "Hide enhanced prompt" : "View enhanced prompt used"}
                      </button>
                      {showEnhancedPrompt && (
                        <p className="rounded-lg bg-navy-950/80 border border-navy-700/60 p-2.5 text-[11px] text-navy-300">
                          {generated.enhanced_prompt}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2 items-center">
                        <select className="sx-input py-1.5 text-xs flex-1 min-w-[180px]" value={targetProject} onChange={(e) => setTargetProject(e.target.value)}>
                          {manuscriptProjects.length === 0 ? (
                            <option value="">No saved manuscript yet (copies caption)</option>
                          ) : (
                            manuscriptProjects.map((p) => (
                              <option key={`${p.module_slug}:${p.id}`} value={`${p.module_slug}:${p.id}`}>
                                {p.module_label} — {p.title}
                              </option>
                            ))
                          )}
                        </select>
                        <button onClick={addToManuscript} className="sx-btn-primary text-xs py-1.5">
                          <FilePlus2 className="h-3.5 w-3.5" /> Add to Manuscript
                        </button>
                        <button onClick={() => { navigator.clipboard.writeText(captionText); flash("Figure caption copied."); }} className="sx-btn-navy text-xs py-1.5">
                          <Copy className="h-3.5 w-3.5" /> Copy caption
                        </button>
                      </div>
                      <p className="text-[10px] text-navy-400">
                        Always verify AI-generated scientific illustrations carefully for chemical/biological accuracy before journal submission.
                      </p>
                    </div>
                  )}
                </div>

                {history.length > 1 && (
                  <div className="sx-card p-4 space-y-2">
                    <div className="text-xs font-semibold text-white">Session Variations ({history.length})</div>
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                      {history.map((h, i) => (
                        <button
                          key={`${h.seed}-${i}`}
                          onClick={() => setGenerated(h)}
                          className={`overflow-hidden rounded-lg border ${generated?.seed === h.seed ? "border-blue-400" : "border-navy-700/60"}`}
                        >
                          <img src={h.dataUrl} alt={`Variation ${i + 1}`} className="h-16 w-full object-cover" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ===== MODE 2: EDITABLE FLOWCHART (PRESERVED) ===== */}
          {mode === "flowchart" && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <div className="sx-card p-5 space-y-3">
                <div><label className="sx-label">Diagram Title</label><input className="sx-input text-xs" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="sx-label">Layout</label>
                    <select className="sx-input text-xs" value={orientation} onChange={(e) => setOrientation(e.target.value as any)}>
                      <option value="horizontal">Horizontal Flow</option>
                      <option value="vertical">Vertical Flowchart</option>
                    </select>
                  </div>
                  <div>
                    <label className="sx-label">Canvas Theme</label>
                    <select className="sx-input text-xs" value={canvasTheme} onChange={(e) => setCanvasTheme(e.target.value as any)}>
                      <option value="navy">Dark Navy</option>
                      <option value="journal-light">Journal Light</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="sx-label">Workflow Steps (use -&gt; between steps)</label>
                  <textarea rows={3} className="sx-input text-xs" value={instructions} onChange={(e) => setInstructions(e.target.value)} />
                  <button disabled={busy} onClick={createScientificDiagram} className="sx-btn-primary mt-2 w-full text-xs">
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    Build Flowchart Nodes
                  </button>
                </div>
                <div className="flex flex-wrap gap-2 pt-2">
                  <button onClick={saveFlowchart} className="sx-btn-navy text-xs flex-1"><Save className="h-3.5 w-3.5" /> Save</button>
                  <button onClick={() => exportSvgRaster("jpeg", 3)} className="sx-btn-navy text-xs"><Download className="h-3.5 w-3.5" /> JPG</button>
                  <button onClick={() => exportSvgRaster("png", 3)} className="sx-btn-primary text-xs"><Download className="h-3.5 w-3.5" /> PNG</button>
                </div>
              </div>

              <div className="lg:col-span-2 space-y-4">
                <div className="sx-card p-5 space-y-3 overflow-x-auto">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-blue-300">Live Vector Flowchart</span>
                    <div className="flex gap-1.5">
                      <button onClick={exportSvg} className="sx-btn-navy px-2.5 py-1 text-[11px]"><FileCode2 className="h-3 w-3" /> SVG</button>
                      <button onClick={exportEditableJson} className="sx-btn-navy px-2.5 py-1 text-[11px]"><Download className="h-3 w-3" /> JSON</button>
                    </div>
                  </div>
                  <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className={`w-full min-w-[520px] rounded-xl border ${isLight ? "border-slate-300 bg-white" : "border-navy-600/50 bg-navy-950"}`}>
                    <defs>
                      <marker id="dx-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                        <path d="M 0 0 L 10 5 L 0 10 z" fill={arrowClr} />
                      </marker>
                    </defs>
                    <rect x="0" y="0" width={W} height={H} fill={bgSvg} />
                    <text x={W / 2} y="32" textAnchor="middle" fill={titleMain} fontSize="15" fontWeight="700">{title}</text>
                    {nodes.map((n, idx) => {
                      const color = KIND_COLOR[n.kind] || "#3b82f6";
                      if (orientation === "horizontal") {
                        const x = 30 + idx * 205;
                        const y = 92;
                        return (
                          <g key={n.id}>
                            <rect x={x} y={y} width={165} height={76} rx={n.kind === "start" || n.kind === "output" ? 34 : 10} fill={boxFill} stroke={color} strokeWidth="2.5" />
                            <text x={x + 82.5} y={y + 28} textAnchor="middle" fill={color} fontSize="9" fontWeight="700">{n.kind.toUpperCase()}</text>
                            <text x={x + 82.5} y={y + 49} textAnchor="middle" fill={textMain} fontSize="11" fontWeight="600">{n.label.slice(0, 22)}</text>
                            {idx < nodes.length - 1 && <line x1={x + 165} y1={y + 38} x2={x + 203} y2={y + 38} stroke={arrowClr} strokeWidth="2" markerEnd="url(#dx-arrow)" />}
                          </g>
                        );
                      }
                      const x = 120;
                      const y = 58 + idx * 96;
                      return (
                        <g key={n.id}>
                          <rect x={x} y={y} width={300} height={60} rx={n.kind === "start" || n.kind === "output" ? 28 : 10} fill={boxFill} stroke={color} strokeWidth="2.5" />
                          <text x={x + 150} y={y + 23} textAnchor="middle" fill={color} fontSize="9" fontWeight="700">{n.kind.toUpperCase()}</text>
                          <text x={x + 150} y={y + 42} textAnchor="middle" fill={textMain} fontSize="12" fontWeight="600">{n.label.slice(0, 34)}</text>
                          {idx < nodes.length - 1 && <line x1={x + 150} y1={y + 60} x2={x + 150} y2={y + 94} stroke={arrowClr} strokeWidth="2" markerEnd="url(#dx-arrow)" />}
                        </g>
                      );
                    })}
                  </svg>
                </div>

                <div className="sx-card p-5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">Editable Steps ({nodes.length})</span>
                    <button onClick={() => setNodes([...nodes, { id: `n${Date.now()}`, label: "New Step", kind: "process" }])} className="text-xs text-blue-300 flex items-center gap-1 hover:underline"><Plus className="h-3.5 w-3.5" /> Add</button>
                  </div>
                  {nodes.map((n, idx) => (
                    <div key={n.id} className="flex gap-2 items-center">
                      <input className="sx-input py-1.5 text-xs flex-1" value={n.label} onChange={(e) => { const c = [...nodes]; c[idx].label = e.target.value; setNodes(c); }} />
                      <select className="sx-input py-1.5 text-[11px] w-28" value={n.kind} onChange={(e) => { const c = [...nodes]; c[idx].kind = e.target.value as any; setNodes(c); }}>
                        <option value="start">Start</option><option value="process">Process</option><option value="decision">Decision</option><option value="output">Output</option>
                      </select>
                      <button onClick={() => { if (idx === 0) return; const c = [...nodes]; [c[idx - 1], c[idx]] = [c[idx], c[idx - 1]]; setNodes(c); }} className="sx-btn-navy px-2 py-1.5 text-xs"><ArrowUp className="h-3.5 w-3.5" /></button>
                      <button onClick={() => { if (idx === nodes.length - 1) return; const c = [...nodes]; [c[idx], c[idx + 1]] = [c[idx + 1], c[idx]]; setNodes(c); }} className="sx-btn-navy px-2 py-1.5 text-xs"><ArrowDown className="h-3.5 w-3.5" /></button>
                      <button onClick={() => setNodes(nodes.filter((_, i) => i !== idx))} className="text-rose-400 p-1"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ===== MODE 2: KROKI.IO VECTOR DIAGRAM STUDIO ===== */}
          {mode === "kroki" && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
              {/* Left Editor */}
              <div className="lg:col-span-2 space-y-4">
                <div className="sx-card-3d p-5 space-y-4">
                  <div>
                    <div className="text-sm font-bold text-white flex items-center gap-2">
                      <FileCode2 className="h-4 w-4 text-cyan-400" /> Kroki.io Vector Diagram Studio
                    </div>
                    <p className="text-[11px] text-navy-300 mt-0.5">
                      Free open-source renderer (no API key needed) — crisp journal-grade SVG &amp; PNG from Mermaid, Graphviz, PlantUML, D2, BlockDiag, Nomnoml &amp; more.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="sx-label">Diagram Title</label>
                      <input className="sx-input text-xs" value={title} onChange={(e) => setTitle(e.target.value)} />
                    </div>
                    <div>
                      <label className="sx-label">Engine (Kroki.io)</label>
                      <select
                        className="sx-input text-xs"
                        value={krokiType}
                        onChange={(e) => {
                          const t = e.target.value;
                          setKrokiType(t);
                          if (KROKI_TEMPLATES[t]) {
                            setKrokiSource(KROKI_TEMPLATES[t].code);
                            setKrokiSvgDataUrl(null);
                          }
                        }}
                      >
                        {Object.entries(KROKI_TEMPLATES).map(([id, meta]) => (
                          <option key={id} value={id}>{meta.label}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Optional AI Code Drafter */}
                  <div className="rounded-lg border border-cyan-500/25 bg-navy-950/60 p-3 space-y-2">
                    <label className="text-[11px] font-semibold text-cyan-200">Describe diagram → AI writes {krokiType} code</label>
                    <textarea
                      rows={2}
                      className="sx-input text-xs"
                      value={krokiAiPrompt}
                      onChange={(e) => setKrokiAiPrompt(e.target.value)}
                      placeholder="e.g. Flowchart for curcumin SLN synthesis, characterization, and release..."
                    />
                    <button
                      type="button"
                      disabled={krokiBusy}
                      onClick={draftKrokiWithAi}
                      className="sx-btn-navy text-xs py-1.5 w-full"
                    >
                      {krokiBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-cyan-300" />}
                      AI Write {krokiType} Code &amp; Render
                    </button>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="sx-label mb-0">Diagram Source Code</label>
                      <button
                        type="button"
                        onClick={() => { navigator.clipboard?.writeText(krokiSource); flash("Source code copied."); }}
                        className="text-[10px] text-cyan-300 hover:underline inline-flex items-center gap-1"
                      >
                        <Copy className="h-3 w-3" /> Copy
                      </button>
                    </div>
                    <textarea
                      rows={10}
                      className="sx-input font-mono text-[11px] leading-relaxed"
                      value={krokiSource}
                      onChange={(e) => setKrokiSource(e.target.value)}
                      spellCheck={false}
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={krokiBusy}
                      onClick={() => renderKroki("svg")}
                      className="sx-btn-primary text-xs flex-1"
                    >
                      {krokiBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                      Render Diagram (Kroki)
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiFetch("/modules/documents", {
                            method: "POST",
                            body: JSON.stringify({
                              module_name: "diagram-xpert",
                              title: title || "Kroki Diagram",
                              doc_type: "kroki",
                              content_json: { mode: "kroki", krokiType, krokiSource },
                            }),
                          });
                          flash("Kroki diagram saved to your library.");
                          loadSaved();
                        } catch (ex: any) { flash("", ex.message); }
                      }}
                      className="sx-btn-navy text-xs"
                    >
                      <Save className="h-3.5 w-3.5" /> Save
                    </button>
                  </div>
                </div>
              </div>

              {/* Right Vector Preview */}
              <div className="lg:col-span-3 space-y-4">
                <div className="sx-card p-5 space-y-3 min-h-[500px] flex flex-col">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-white">
                      Vector Output Preview ({KROKI_TEMPLATES[krokiType]?.label || krokiType})
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setKrokiBg((b) => (b === "white" ? "dark" : "white"))}
                        className="sx-btn-navy text-[11px] py-1 px-2.5"
                      >
                        Canvas: {krokiBg === "white" ? "White" : "Dark"}
                      </button>
                      {krokiSvgDataUrl && (
                        <>
                          <a
                            href={krokiSvgDataUrl}
                            download={`${title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "diagram"}-${krokiType}.svg`}
                            className="sx-btn-navy text-[11px] py-1 px-2.5 inline-flex items-center gap-1"
                          >
                            <Download className="h-3.5 w-3.5" /> SVG
                          </a>
                          <button
                            type="button"
                            disabled={krokiBusy}
                            onClick={() => renderKroki("png")}
                            className="sx-btn-primary text-[11px] py-1 px-2.5"
                          >
                            <Download className="h-3.5 w-3.5" /> PNG
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div
                    className={`flex-1 rounded-xl border border-navy-700/70 p-4 flex items-center justify-center overflow-auto min-h-[420px] ${
                      krokiBg === "white" ? "bg-white" : "bg-navy-950"
                    }`}
                  >
                    {krokiBusy ? (
                      <div className="flex items-center gap-2 text-xs text-cyan-500">
                        <Loader2 className="h-5 w-5 animate-spin" /> Rendering via Kroki.io…
                      </div>
                    ) : krokiSvgDataUrl ? (
                      <img src={krokiSvgDataUrl} alt={title} className="max-w-full max-h-[600px] h-auto object-contain" />
                    ) : (
                      <div className={`text-center text-xs space-y-2 ${krokiBg === "white" ? "text-slate-600" : "text-navy-300"}`}>
                        <FileCode2 className="h-10 w-10 mx-auto opacity-50" />
                        <p>Click <strong>Render Diagram (Kroki)</strong> to generate a crisp publication-ready vector SVG.</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {savedDiagrams.length > 0 && (
            <div className="sx-card p-5 space-y-2 text-xs">
              <h3 className="text-sm font-semibold text-white">Saved Diagrams &amp; Image Prompts ({savedDiagrams.length})</h3>
              <div className="divide-y divide-navy-700/40">
                {savedDiagrams.map((d) => (
                  <div key={d.id} className="flex items-center justify-between gap-2 py-2">
                    <button
                      onClick={() => {
                        const c = d.content_json || {};
                        setTitle(d.title || "Diagram");
                        if (d.doc_type === "ai_image" || c.mode === "image") {
                          setMode("image");
                          if (c.prompt) setImgPrompt(c.prompt);
                          if (c.diagramStyle) setDiagramStyle(c.diagramStyle);
                          if (c.background) setBackground(c.background);
                          if (c.aspectRatio) setAspectRatio(c.aspectRatio);
                        } else if (d.doc_type === "kroki" || c.mode === "kroki") {
                          setMode("kroki");
                          if (c.krokiType) setKrokiType(c.krokiType);
                          if (c.krokiSource) setKrokiSource(c.krokiSource);
                        } else {
                          setMode("flowchart");
                          setDiagramId(d.id);
                          if (c.instructions) setInstructions(c.instructions);
                          if (c.orientation) setOrientation(c.orientation);
                          if (c.canvasTheme) setCanvasTheme(c.canvasTheme);
                          if (Array.isArray(c.nodes)) setNodes(c.nodes);
                        }
                        flash(`Loaded "${d.title}".`);
                      }}
                      className="text-left flex-1 min-w-0"
                    >
                      <div className="font-medium text-white hover:text-blue-300 truncate">{d.title}</div>
                      <div className="text-[10px] text-navy-400">{d.doc_type === "ai_image" ? "AI Image Prompt" : d.doc_type === "kroki" ? "Kroki Diagram" : "Flowchart"} · Updated {formatDateTime(d.updated_at)}</div>
                    </button>
                    <button
                      onClick={async () => {
                        await apiFetch(`/modules/documents/${d.id}`, { method: "DELETE" });
                        if (diagramId === d.id) setDiagramId(null);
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
      </SubscriptionGate>
    </DashboardShell>
  );
}
