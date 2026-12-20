"use client";

import React, { useEffect, useState } from "react";
import { Loader2, Mic, Plus, Send, Trash2, Volume2, VolumeX } from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { SubscriptionGate } from "@/components/SubscriptionGate";
import { speakFemaleVoice, stopSpeaking, useShree } from "@/contexts/ShreeContext";
import { apiFetch, formatDateTime } from "@/lib/api";

interface ConvItem {
  id: number;
  title: string;
  active_feature: string | null;
  message_count?: number;
  updated_at: string;
}

interface MsgItem {
  id?: number;
  role: "user" | "assistant";
  content: string;
  provider?: string;
  created_at?: string;
}

export default function ShreeAssistantPage() {
  const { setIsOpen, askShree, voiceConfig, userVoiceEnabled, setUserVoiceEnabled, effectiveVoiceEnabled } = useShree();
  const [status, setStatus] = useState<any>(null);
  const [convs, setConvs] = useState<ConvItem[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<MsgItem[]>([]);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const loadConvs = () =>
    apiFetch<ConvItem[]>("/shree/conversations")
      .then(setConvs)
      .catch(() => {});

  useEffect(() => {
    apiFetch("/shree/status", { auth: "none" }).then(setStatus).catch(() => {});
    loadConvs();
  }, []);

  const openConv = async (cid: number) => {
    setErr("");
    try {
      const msgs = await apiFetch<MsgItem[]>(`/shree/conversations/${cid}/messages`);
      setActiveConvId(cid);
      setMessages(msgs);
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const deleteConv = async (cid: number) => {
    setErr("");
    try {
      await apiFetch(`/shree/conversations/${cid}`, { method: "DELETE" });
      setConvs((prev) => prev.filter((c) => c.id !== cid));
      if (activeConvId === cid) {
        setActiveConvId(null);
        setMessages([]);
      }
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const clearAll = async () => {
    setErr("");
    try {
      await apiFetch("/shree/conversations", { method: "DELETE" });
      setConvs([]);
      setActiveConvId(null);
      setMessages([]);
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const send = async () => {
    const text = prompt.trim();
    if (!text || busy) return;
    setPrompt("");
    setErr("");
    setMessages((prev) => [...prev, { role: "user", content: text }]);
    setBusy(true);
    try {
      const res = await apiFetch<any>("/shree/chat", {
        method: "POST",
        body: JSON.stringify({
          message: text,
          conversation_id: activeConvId,
          feature_context: "shree-ai-assistant",
        }),
      });
      setActiveConvId(res.conversation_id);
      setMessages((prev) => [...prev, { role: "assistant", content: res.reply, provider: res.provider }]);
      if (effectiveVoiceEnabled && voiceConfig.spoken_replies_enabled) {
        speakFemaleVoice(res.reply, { rate: voiceConfig.speech_rate, pitch: voiceConfig.speech_pitch });
      }
      loadConvs();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <DashboardShell featureSlug="shree-ai-assistant">
      <SubscriptionGate>
        <div className="space-y-6">
          {/* Header */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-navy-600/30 pb-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-white">Shree AI Assistant</h1>
              <p className="mt-1 text-sm text-navy-300">
                Ask scientific questions, review previous chats, or continue where you left off.
              </p>
              <div className="mt-2 flex items-center gap-2 text-xs">
                <span className={`h-2 w-2 rounded-full ${status?.llm_connected ? "bg-emerald-400" : "bg-amber-400"}`} />
                <span className="text-navy-200">
                  {status?.llm_connected ? `${status.ai_provider} · ${status.ai_model}` : "Local scientific tools (no LLM key active)"}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {voiceConfig.voice_enabled && (
                <button
                  onClick={() => {
                    const next = !userVoiceEnabled;
                    setUserVoiceEnabled(next);
                    if (!next) stopSpeaking();
                  }}
                  className="sx-btn-navy text-xs py-1.5"
                >
                  {userVoiceEnabled ? <Volume2 className="h-3.5 w-3.5 text-blue-300" /> : <VolumeX className="h-3.5 w-3.5 text-navy-400" />}
                  {userVoiceEnabled ? "Voice on" : "Voice muted"}
                </button>
              )}
              <button onClick={() => setIsOpen(true)} className="sx-btn-navy text-xs py-1.5">
                <Mic className="h-3.5 w-3.5" /> Voice console
              </button>
            </div>
          </div>

          {err && <div className="rounded-lg border border-rose-500/35 bg-rose-950/40 px-4 py-2 text-xs text-rose-200">{err}</div>}

          {/* Two-Pane Interactive History + Chat Workspace */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left: Previous Conversations */}
            <aside className="sx-card p-4 space-y-3 lg:col-span-4 h-fit max-h-[580px] flex flex-col">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-white">Previous chats ({convs.length})</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => { setActiveConvId(null); setMessages([]); }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-300 hover:underline"
                  >
                    <Plus className="h-3.5 w-3.5" /> New
                  </button>
                  {convs.length > 0 && (
                    <button onClick={clearAll} className="text-[11px] text-rose-300 hover:underline">
                      Clear all
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                {convs.length === 0 ? (
                  <p className="py-8 text-center text-xs text-navy-400">No saved conversations yet.</p>
                ) : (
                  convs.map((c) => (
                    <div
                      key={c.id}
                      className={`flex items-start justify-between gap-2 rounded-lg border p-2.5 transition ${
                        activeConvId === c.id ? "border-blue-400/45 bg-navy-800" : "border-navy-700/45 bg-navy-950/50 hover:border-navy-500"
                      }`}
                    >
                      <button onClick={() => openConv(c.id)} className="min-w-0 flex-1 text-left">
                        <div className="truncate text-xs font-medium text-white">{c.title}</div>
                        <div className="mt-0.5 text-[10.5px] text-navy-400">
                          {c.message_count ?? 0} messages · {formatDateTime(c.updated_at)}
                        </div>
                      </button>
                      <button
                        onClick={() => deleteConv(c.id)}
                        title="Delete conversation"
                        className="rounded p-1 text-navy-400 hover:bg-rose-950/50 hover:text-rose-300 shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </aside>

            {/* Right: Active Conversation Thread */}
            <section className="sx-card flex flex-col h-[580px] overflow-hidden lg:col-span-8">
              <div className="flex-1 overflow-y-auto p-5 space-y-3">
                {messages.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center text-center space-y-4">
                    <p className="text-sm text-navy-300 max-w-sm">
                      Start a new scientific question, or select a previous conversation on the left.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      {[
                        "Calculate C1=1000 C2=25 V2=50",
                        "Explain Stock Preparation",
                        "Explain Solvent Compatibility",
                        "Explain LOD and LOQ",
                      ].map((cmd) => (
                        <button key={cmd} onClick={() => askShree(cmd)} className="sx-btn-navy text-xs py-1.5">
                          {cmd}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((m, i) => (
                    <div key={m.id ?? i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                      <div
                        className={`max-w-[82%] whitespace-pre-wrap rounded-xl px-4 py-2.5 text-sm leading-relaxed ${
                          m.role === "user"
                            ? "bg-blue-600/25 border border-blue-400/35 text-white"
                            : "bg-navy-900 border border-navy-600/40 text-navy-50"
                        }`}
                      >
                        {m.content}
                        {m.provider && <div className="mt-1.5 font-mono text-[10px] text-navy-400">{m.provider}</div>}
                      </div>
                    </div>
                  ))
                )}
                {busy && (
                  <div className="flex items-center gap-2 text-xs text-navy-300">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Shree is thinking...
                  </div>
                )}
              </div>

              <div className="border-t border-navy-600/35 bg-navy-900/70 p-3 flex gap-2">
                <input
                  className="sx-input text-sm"
                  placeholder="Ask Shree a scientific question or command..."
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && send()}
                />
                <button disabled={busy || !prompt.trim()} onClick={send} className="sx-btn-primary shrink-0">
                  <Send className="h-4 w-4" /> Send
                </button>
              </div>
            </section>
          </div>
        </div>
      </SubscriptionGate>
    </DashboardShell>
  );
}
