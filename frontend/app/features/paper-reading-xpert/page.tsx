"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  FileSearch,
  FileText,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { SubscriptionGate } from "@/components/SubscriptionGate";
import { API_BASE, apiFetch, getToken } from "@/lib/api";

interface RagPage {
  page_no: number;
  text: string;
}

interface RagCitation {
  chunk_id: number;
  page_no: number;
  score: number;
  excerpt: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  mode?: string;
  provider?: string | null;
  model?: string | null;
  citations?: RagCitation[];
}

interface SavedDocSummary {
  id: number;
  title: string;
  original_filename: string;
  doc_type: string;
  file_size: number;
  page_count: number;
  word_count: number;
  created_at: string;
}

const QUICK_PROMPTS = [
  "Summarize key findings",
  "Extract methodology",
  "List limitations & gaps",
  "Key tables & metrics",
  "Main conclusion",
];

function renderAnswerWithCitations(
  text: string,
  onJumpToPage: (pageNo: number) => void
) {
  const parts = text.split(/(\[Page\s+\d+\])/gi);
  return parts.map((part, idx) => {
    const match = part.match(/^\[Page\s+(\d+)\]$/i);
    if (match) {
      const pno = Number(match[1]);
      return (
        <button
          key={idx}
          type="button"
          onClick={() => onJumpToPage(pno)}
          className="mx-0.5 inline-flex items-center rounded-md border border-cyan-400/50 bg-cyan-500/20 px-1.5 py-0.5 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/35 transition"
          title={`Jump to Page ${pno}`}
        >
          Page {pno}
        </button>
      );
    }
    // Lightweight bold (**text**) rendering without dangerouslySetInnerHTML
    const boldParts = part.split(/(\*\*[^*]+\*\*)/g);
    return (
      <span key={idx}>
        {boldParts.map((bp, bi) =>
          bp.startsWith("**") && bp.endsWith("**") ? (
            <strong key={bi} className="font-semibold text-white">
              {bp.slice(2, -2)}
            </strong>
          ) : (
            <span key={bi}>{bp}</span>
          )
        )}
      </span>
    );
  });
}

export default function PaperReadingXpertPage() {
  const [savedDocs, setSavedDocs] = useState<SavedDocSummary[]>([]);
  const [doc, setDoc] = useState<any>(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [leftTab, setLeftTab] = useState<"original" | "pages" | "sections">("original");
  const [activePage, setActivePage] = useState<number>(1);
  const [highlightedPage, setHighlightedPage] = useState<number | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [expandedCitations, setExpandedCitations] = useState<Record<string, boolean>>({});
  const [question, setQuestion] = useState("");
  const [busyUpload, setBusyUpload] = useState(false);
  const [busyChat, setBusyChat] = useState(false);
  const [err, setErr] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  const chatEndRef = useRef<HTMLDivElement>(null);
  const pageRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const loadSavedDocs = useCallback(async () => {
    try {
      const list = await apiFetch<SavedDocSummary[]>("/modules/paper-reading/documents");
      setSavedDocs(Array.isArray(list) ? list : []);
    } catch {
      // ignore if user not yet subscribed or offline
    }
  }, []);

  useEffect(() => {
    loadSavedDocs();
  }, [loadSavedDocs]);

  // Revoke previous blob URL cleanly on change or unmount
  useEffect(() => {
    return () => {
      if (pdfBlobUrl) {
        URL.revokeObjectURL(pdfBlobUrl);
      }
    };
  }, [pdfBlobUrl]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busyChat]);

  const loadOriginalBlob = useCallback(async (docId: number, docType: string) => {
    setPdfBlobUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    if (docType !== "pdf") return;
    setPdfLoading(true);
    try {
      const tok = getToken("user");
      const res = await fetch(`${API_BASE}/modules/paper-reading/${docId}/file`, {
        headers: tok ? { Authorization: `Bearer ${tok}` } : {},
      });
      if (!res.ok) throw new Error(`Could not load PDF preview (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setPdfBlobUrl(url);
    } catch (e: any) {
      setErr(e?.message || "Failed to load original PDF preview.");
    } finally {
      setPdfLoading(false);
    }
  }, []);

  const openDocument = useCallback(
    async (docId: number) => {
      setErr("");
      setStatusMsg("");
      try {
        const res = await apiFetch(`/modules/paper-reading/${docId}`);
        setDoc(res);
        setMessages([]);
        setExpandedCitations({});
        setActivePage(1);
        setHighlightedPage(null);
        setLeftTab(res.doc_type === "pdf" ? "original" : "pages");
        await loadOriginalBlob(res.id, res.doc_type);
      } catch (e: any) {
        setErr(e?.message || "Could not open saved document.");
      }
    },
    [loadOriginalBlob]
  );

  const uploadDocument = async (file: File) => {
    setErr("");
    setStatusMsg("");
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".doc")) {
      setErr("Legacy binary .doc files cannot be parsed directly. Please save as .docx or .pdf and upload again.");
      return;
    }
    setBusyUpload(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await apiFetch("/modules/paper-reading/upload", {
        method: "POST",
        body: fd,
      });
      setDoc(res);
      setMessages([]);
      setExpandedCitations({});
      setActivePage(1);
      setHighlightedPage(null);
      setLeftTab(res.doc_type === "pdf" ? "original" : "pages");
      setStatusMsg(
        `Indexed "${res.original_filename}" (${res.analysis?.page_count || 1} pages, ${
          res.analysis?.chunk_count || 0
        } RAG chunks).`
      );
      await loadOriginalBlob(res.id, res.doc_type);
      await loadSavedDocs();
    } catch (e: any) {
      setErr(e?.message || "Upload failed.");
    } finally {
      setBusyUpload(false);
    }
  };

  const deleteCurrentDoc = async () => {
    if (!doc) return;
    setErr("");
    try {
      await apiFetch(`/modules/documents/${doc.id}`, { method: "DELETE" });
      setDoc(null);
      setMessages([]);
      setPdfBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setStatusMsg("Document removed from your library.");
      await loadSavedDocs();
    } catch (e: any) {
      setErr(e?.message || "Could not delete document.");
    }
  };

  const jumpToPage = (pageNo: number) => {
    setActivePage(pageNo);
    setHighlightedPage(pageNo);
    // For PDFs we can either update iframe hash or switch to Pages Reader to show exact highlighted chunk
    if (doc?.doc_type === "pdf" && leftTab === "original") {
      // Switch to Pages Reader so user immediately sees the cited page text highlighted clearly
      setLeftTab("pages");
    } else if (leftTab === "sections") {
      setLeftTab("pages");
    }
    setTimeout(() => {
      const el = pageRefs.current[pageNo];
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  };

  const sendMessage = async (promptOverride?: string) => {
    const q = (promptOverride ?? question).trim();
    if (!doc || !q || busyChat) return;
    setErr("");
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: q,
    };
    const nextHistory = [...messages, userMsg].map((m) => ({
      role: m.role,
      content: m.content,
    }));
    setMessages((prev) => [...prev, userMsg]);
    if (!promptOverride) setQuestion("");
    setBusyChat(true);

    try {
      const res = await apiFetch(`/modules/paper-reading/${doc.id}/chat`, {
        method: "POST",
        body: JSON.stringify({ question: q, history: nextHistory.slice(-6) }),
      });
      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: res.answer || "No answer returned.",
        mode: res.mode,
        provider: res.provider,
        model: res.model,
        citations: res.citations || [],
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (e: any) {
      setErr(e?.message || "Chat request failed.");
    } finally {
      setBusyChat(false);
    }
  };

  const pages: RagPage[] = doc?.analysis?.pages || [];
  const sections: Record<string, string> = doc?.analysis?.sections || {};
  const iframeSrc = pdfBlobUrl ? `${pdfBlobUrl}#page=${activePage}` : null;

  return (
    <DashboardShell featureSlug="paper-reading-xpert">
      <SubscriptionGate>
        <div className="space-y-4">
          {/* Header & Top Action Bar */}
          <div className="sx-card p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h1 className="text-xl font-bold text-white flex items-center gap-2">
                <FileSearch className="h-5 w-5 text-cyan-400" /> PaperReadingXpert — Split-Screen RAG Studio
              </h1>
              <p className="text-xs text-navy-200 mt-0.5">
                Left side shows your actual PDF/DOCX document; right side chats strictly grounded in retrieved passages with page citations.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {savedDocs.length > 0 && (
                <select
                  className="sx-input text-xs py-2 w-56"
                  value={doc?.id || ""}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    if (id) openDocument(id);
                  }}
                >
                  <option value="">Open Saved Paper ({savedDocs.length})</option>
                  {savedDocs.map((d) => (
                    <option key={d.id} value={d.id}>
                      [{d.doc_type.toUpperCase()}] {d.original_filename} ({d.page_count}p)
                    </option>
                  ))}
                </select>
              )}

              <label className="sx-btn-primary cursor-pointer text-xs py-2 px-3.5 shrink-0">
                {busyUpload ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Indexing…
                  </>
                ) : (
                  <>
                    <Upload className="h-3.5 w-3.5" /> Upload PDF / DOCX
                  </>
                )}
                <input
                  type="file"
                  accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="hidden"
                  disabled={busyUpload}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) uploadDocument(f);
                    e.target.value = "";
                  }}
                />
              </label>

              {doc && (
                <button
                  type="button"
                  onClick={deleteCurrentDoc}
                  className="sx-btn-navy text-xs py-2 px-3 text-rose-300 border-rose-500/30 hover:border-rose-400"
                  title="Delete current paper"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {err && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs text-rose-200">
              {err}
            </div>
          )}
          {statusMsg && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-200">
              {statusMsg}
            </div>
          )}

          {/* Empty State Upload Dropzone */}
          {!doc ? (
            <label className="sx-card-hover flex cursor-pointer flex-col items-center justify-center border-dashed border-2 border-cyan-400/40 py-20 px-6 text-center">
              <Upload className="h-12 w-12 text-cyan-400 mb-3" />
              <span className="text-base font-bold text-white">
                {busyUpload ? "Extracting pages & building RAG index…" : "Upload a PDF, Word (.docx), or TXT Paper to Start"}
              </span>
              <span className="text-xs text-navy-300 mt-1.5 max-w-md">
                Documents are split into page-indexed RAG chunks privately for your account. Legacy binary .doc files are rejected — save as .docx or .pdf first.
              </span>
              <input
                type="file"
                accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="hidden"
                disabled={busyUpload}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) uploadDocument(f);
                  e.target.value = "";
                }}
              />
            </label>
          ) : (
            /* 50/50 Split-Screen RAG Studio */
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-stretch">
              {/* LEFT PANE: Document Viewer */}
              <div className="lg:col-span-6 sx-card flex flex-col overflow-hidden h-[76vh] min-h-[540px]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-navy-700/60 bg-navy-950/60 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate flex items-center gap-1.5">
                      <BookOpen className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                      <span className="truncate">{doc.original_filename}</span>
                    </div>
                    <div className="text-[11px] text-navy-300">
                      {doc.doc_type?.toUpperCase()} • {doc.analysis?.page_count || pages.length || 1} pages •{" "}
                      {doc.analysis?.word_count || 0} words • {doc.analysis?.chunk_count || 0} chunks
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {doc.doc_type === "pdf" && (
                      <button
                        type="button"
                        onClick={() => setLeftTab("original")}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                          leftTab === "original"
                            ? "bg-cyan-500/25 text-cyan-200 border border-cyan-400/50"
                            : "text-navy-300 hover:bg-navy-800/70"
                        }`}
                      >
                        Original PDF
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setLeftTab("pages")}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                        leftTab === "pages"
                          ? "bg-cyan-500/25 text-cyan-200 border border-cyan-400/50"
                          : "text-navy-300 hover:bg-navy-800/70"
                      }`}
                    >
                      Pages Reader
                    </button>
                    <button
                      type="button"
                      onClick={() => setLeftTab("sections")}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                        leftTab === "sections"
                          ? "bg-cyan-500/25 text-cyan-200 border border-cyan-400/50"
                          : "text-navy-300 hover:bg-navy-800/70"
                      }`}
                    >
                      Sections
                    </button>
                  </div>
                </div>

                {/* Viewer Body */}
                <div className="flex-1 overflow-auto bg-navy-950/40 relative">
                  {leftTab === "original" && doc.doc_type === "pdf" ? (
                    pdfLoading ? (
                      <div className="flex h-full items-center justify-center text-xs text-navy-300 gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-cyan-400" /> Loading original PDF viewer…
                      </div>
                    ) : iframeSrc ? (
                      <iframe
                        src={iframeSrc}
                        title={doc.original_filename}
                        className="w-full h-full border-0 bg-white"
                      />
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs text-navy-300 gap-2">
                        <FileText className="h-8 w-8 text-navy-500" />
                        <span>PDF preview unavailable. Use the Pages Reader tab to inspect every extracted page.</span>
                      </div>
                    )
                  ) : leftTab === "sections" ? (
                    <div className="p-4 space-y-3">
                      {Object.keys(sections).length === 0 ? (
                        <p className="text-xs text-navy-300">No structured section headers detected.</p>
                      ) : (
                        Object.entries(sections).map(([name, text]) => (
                          <div key={name} className="rounded-xl border border-navy-700/60 bg-navy-900/70 p-3.5 space-y-1.5">
                            <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-300">{name}</div>
                            <p className="text-xs leading-relaxed text-navy-100 whitespace-pre-wrap">{text}</p>
                          </div>
                        ))
                      )}
                      {doc.analysis?.key_findings?.length > 0 && (
                        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 space-y-1.5">
                          <div className="text-[11px] font-bold uppercase text-emerald-300">Extracted Key Findings</div>
                          <ul className="list-disc pl-4 text-xs text-emerald-50 space-y-1">
                            {doc.analysis.key_findings.map((k: string, i: number) => (
                              <li key={i}>{k}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {doc.analysis?.limitations?.length > 0 && (
                        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 space-y-1.5">
                          <div className="text-[11px] font-bold uppercase text-amber-300">Limitations</div>
                          <ul className="list-disc pl-4 text-xs text-amber-50 space-y-1">
                            {doc.analysis.limitations.map((k: string, i: number) => (
                              <li key={i}>{k}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {doc.analysis?.table_mentions?.length > 0 && (
                        <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3.5 space-y-1.5">
                          <div className="text-[11px] font-bold uppercase text-cyan-300">Table Mentions</div>
                          <ul className="list-disc pl-4 text-xs text-cyan-50 space-y-1">
                            {doc.analysis.table_mentions.map((k: string, i: number) => (
                              <li key={i}>{k}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-4 space-y-3">
                      {doc.doc_type !== "pdf" && (
                        <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-[11px] text-cyan-100">
                          {doc.doc_type.toUpperCase()} document rendered as paginated reader blocks (~320 words per virtual page) so citations match accurately.
                        </div>
                      )}
                      {pages.length === 0 ? (
                        <p className="text-xs text-navy-300">No readable page text extracted.</p>
                      ) : (
                        pages.map((pg) => {
                          const isHi = highlightedPage === pg.page_no;
                          return (
                            <div
                              key={pg.page_no}
                              ref={(el) => {
                                pageRefs.current[pg.page_no] = el;
                              }}
                              className={`rounded-xl border p-4 transition ${
                                isHi
                                  ? "border-cyan-400 bg-cyan-500/10 shadow-[0_0_20px_rgba(34,211,238,0.18)]"
                                  : "border-navy-700/60 bg-white/[0.03]"
                              }`}
                            >
                              <div className="mb-2 flex items-center justify-between border-b border-navy-700/50 pb-1.5">
                                <span
                                  className={`text-[11px] font-bold uppercase tracking-wider ${
                                    isHi ? "text-cyan-300" : "text-navy-300"
                                  }`}
                                >
                                  Page {pg.page_no}
                                </span>
                                {isHi && (
                                  <span className="rounded bg-cyan-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-200">
                                    Cited in chat
                                  </span>
                                )}
                              </div>
                              <p className="text-xs leading-6 text-navy-100 whitespace-pre-wrap font-serif">
                                {pg.text || "(No extractable text on this page)"}
                              </p>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* RIGHT PANE: Grounded RAG Chat */}
              <div className="lg:col-span-6 sx-card flex flex-col overflow-hidden h-[76vh] min-h-[540px]">
                <div className="flex items-center justify-between border-b border-navy-700/60 bg-navy-950/60 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-cyan-400" />
                    <div>
                      <div className="text-xs font-bold text-white">Document-Grounded RAG Chat</div>
                      <div className="text-[11px] text-navy-300">
                        Answers only from retrieved passages • Click any [Page X] badge to jump left
                      </div>
                    </div>
                  </div>
                  {messages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setMessages([])}
                      className="text-[11px] text-navy-300 hover:text-white px-2 py-1 rounded border border-navy-700/60 hover:border-navy-500 transition"
                    >
                      Clear chat
                    </button>
                  )}
                </div>

                {/* Chat Messages */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {messages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-4">
                      <Sparkles className="h-8 w-8 text-cyan-400/80 mb-2" />
                      <div className="text-sm font-bold text-white">Ask anything about this paper</div>
                      <p className="text-xs text-navy-300 mt-1 max-w-sm">
                        Retrieves the top 5 IDF-weighted chunks with exact page numbers. Uses your configured LLM when active, or honest extractive passage retrieval otherwise.
                      </p>
                      <div className="mt-4 flex flex-wrap justify-center gap-2">
                        {QUICK_PROMPTS.map((qp) => (
                          <button
                            key={qp}
                            type="button"
                            onClick={() => sendMessage(qp)}
                            className="rounded-full border border-cyan-400/35 bg-cyan-500/10 px-3 py-1.5 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 transition"
                          >
                            {qp}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    messages.map((m) => (
                      <div
                        key={m.id}
                        className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
                      >
                        <div
                          className={`max-w-[92%] rounded-2xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                            m.role === "user"
                              ? "bg-cyan-500/20 border border-cyan-400/40 text-white"
                              : "bg-navy-900/85 border border-navy-700/70 text-navy-100"
                          }`}
                        >
                          {m.role === "assistant"
                            ? renderAnswerWithCitations(m.content, jumpToPage)
                            : m.content}
                        </div>

                        {m.role === "assistant" && (
                          <div className="mt-1.5 max-w-[92%] space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                              <span
                                className={`rounded-full px-2 py-0.5 font-semibold border ${
                                  m.mode === "rag_llm"
                                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                                    : "border-amber-500/40 bg-amber-500/10 text-amber-200"
                                }`}
                              >
                                {m.mode === "rag_llm"
                                  ? `RAG + LLM (${m.provider || "connected"}${m.model ? ` / ${m.model}` : ""})`
                                  : "Local Extractive RAG (No LLM key active)"}
                              </span>
                              {m.citations && m.citations.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedCitations((prev) => ({
                                      ...prev,
                                      [m.id]: !prev[m.id],
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 rounded-full border border-navy-600/60 bg-navy-900 px-2 py-0.5 text-navy-200 hover:border-cyan-400/50 transition"
                                >
                                  {m.citations.length} retrieved passages
                                  {expandedCitations[m.id] ? (
                                    <ChevronUp className="h-3 w-3" />
                                  ) : (
                                    <ChevronDown className="h-3 w-3" />
                                  )}
                                </button>
                              )}
                            </div>

                            {/* Quick page jump chips */}
                            {m.citations && m.citations.length > 0 && !expandedCitations[m.id] && (
                              <div className="flex flex-wrap gap-1">
                                {Array.from(new Set(m.citations.map((c) => c.page_no))).map((pno) => (
                                  <button
                                    key={pno}
                                    type="button"
                                    onClick={() => jumpToPage(pno)}
                                    className="rounded border border-cyan-500/30 bg-navy-950/70 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
                                  >
                                    Jump p.{pno}
                                  </button>
                                ))}
                              </div>
                            )}

                            {expandedCitations[m.id] && m.citations && (
                              <div className="rounded-xl border border-navy-700/70 bg-navy-950/80 p-2.5 space-y-2">
                                {m.citations.map((c) => (
                                  <div
                                    key={c.chunk_id}
                                    className="rounded-lg border border-navy-800 bg-navy-900/60 p-2 text-[11px]"
                                  >
                                    <div className="flex items-center justify-between mb-1">
                                      <button
                                        type="button"
                                        onClick={() => jumpToPage(c.page_no)}
                                        className="font-bold text-cyan-300 hover:underline"
                                      >
                                        Page {c.page_no} (Chunk #{c.chunk_id})
                                      </button>
                                      <span className="text-[10px] text-navy-400">
                                        relevance {c.score}
                                      </span>
                                    </div>
                                    <p className="text-navy-200 leading-relaxed">{c.excerpt}</p>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))
                  )}

                  {busyChat && (
                    <div className="flex items-center gap-2 text-xs text-cyan-300 px-2">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Retrieving passages &amp; generating grounded answer…
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </div>

                {/* Quick prompts bar when chat already active */}
                {messages.length > 0 && (
                  <div className="border-t border-navy-800/80 bg-navy-950/40 px-3 py-1.5 flex gap-1.5 overflow-x-auto">
                    {QUICK_PROMPTS.map((qp) => (
                      <button
                        key={qp}
                        type="button"
                        disabled={busyChat}
                        onClick={() => sendMessage(qp)}
                        className="shrink-0 rounded-full border border-navy-700 bg-navy-900/80 px-2.5 py-1 text-[10px] text-navy-200 hover:border-cyan-400/50 hover:text-cyan-200 transition"
                      >
                        {qp}
                      </button>
                    ))}
                  </div>
                )}

                {/* Input bar */}
                <div className="border-t border-navy-700/60 bg-navy-950/70 p-3 flex gap-2">
                  <input
                    className="sx-input text-xs py-2.5"
                    placeholder="Ask a question about this uploaded document (Enter to send)…"
                    value={question}
                    disabled={busyChat}
                    onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        sendMessage();
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={busyChat || !question.trim()}
                    onClick={() => sendMessage()}
                    className="sx-btn-primary shrink-0 text-xs px-4"
                  >
                    <Send className="h-3.5 w-3.5" /> Send
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </SubscriptionGate>
    </DashboardShell>
  );
}
