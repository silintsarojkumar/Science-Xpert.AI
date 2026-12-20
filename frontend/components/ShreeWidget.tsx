"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  History,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Plus,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { apiFetch, formatDateTime } from "@/lib/api";
import { speakFemaleVoice, stopSpeaking, useShree } from "@/contexts/ShreeContext";
import { useAuth } from "@/contexts/AuthContext";

interface Msg {
  role: "user" | "assistant";
  content: string;
  provider?: string;
  tool_calls?: any[];
}

interface ConvSummary {
  id: number;
  title: string;
  active_feature: string | null;
  message_count?: number;
  updated_at: string;
}

const WELCOME_MSG: Msg = {
  role: "assistant",
  content:
    "Shree AI Assistant ready. Ask about dilution math, Hansen Ra parameters, UV calibration curves, or issue a navigation command (e.g. \"Open DrugXpert\").",
};

export const ShreeWidget: React.FC = () => {
  const router = useRouter();
  const { user } = useAuth();
  const {
    activeFeature,
    contextData,
    isOpen,
    setIsOpen,
    voiceMode,
    setVoiceMode,
    voiceConfig,
    userVoiceEnabled,
    setUserVoiceEnabled,
    effectiveVoiceEnabled,
    pendingPrompt,
    clearPendingPrompt,
  } = useShree();

  const [messages, setMessages] = useState<Msg[]>([WELCOME_MSG]);
  const [input, setInput] = useState("");
  const [convId, setConvId] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [wakeActive, setWakeActive] = useState(false);
  const [statusNote, setStatusNote] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [historyList, setHistoryList] = useState<ConvSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const recognitionRef = useRef<any>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, isOpen, showHistory]);

  const loadHistory = async () => {
    if (!user) return;
    setHistoryLoading(true);
    try {
      const list = await apiFetch<ConvSummary[]>("/shree/conversations", { auth: "user" });
      setHistoryList(list);
    } catch {
      // ignore
    } finally {
      setHistoryLoading(false);
    }
  };

  const openConversation = async (cid: number) => {
    try {
      const msgs = await apiFetch<Msg[]>(`/shree/conversations/${cid}/messages`, { auth: "user" });
      setConvId(cid);
      setMessages(msgs.length ? msgs : [WELCOME_MSG]);
      setShowHistory(false);
    } catch (err: any) {
      setStatusNote(err.message || "Could not load conversation.");
    }
  };

  const deleteConversation = async (cid: number) => {
    try {
      await apiFetch(`/shree/conversations/${cid}`, { auth: "user", method: "DELETE" });
      setHistoryList((prev) => prev.filter((c) => c.id !== cid));
      if (convId === cid) {
        setConvId(null);
        setMessages([WELCOME_MSG]);
      }
    } catch (err: any) {
      setStatusNote(err.message || "Could not delete conversation.");
    }
  };

  const clearAllHistory = async () => {
    try {
      await apiFetch("/shree/conversations", { auth: "user", method: "DELETE" });
      setHistoryList([]);
      setConvId(null);
      setMessages([WELCOME_MSG]);
    } catch (err: any) {
      setStatusNote(err.message || "Could not clear history.");
    }
  };

  const startNewChat = () => {
    setConvId(null);
    setMessages([WELCOME_MSG]);
    setShowHistory(false);
    setStatusNote("");
  };

  const sendMessage = async (textOverride?: string) => {
    const msg = (textOverride ?? input).trim();
    if (!msg || sending) return;
    setInput("");
    setShowHistory(false);
    setMessages((prev) => [...prev, { role: "user", content: msg }]);
    setSending(true);
    try {
      const res = await apiFetch<any>("/shree/chat", {
        auth: "user",
        method: "POST",
        body: JSON.stringify({
          message: msg,
          conversation_id: convId,
          feature_context: activeFeature,
          context_data: contextData,
        }),
      });
      setConvId(res.conversation_id);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: res.reply, provider: res.provider, tool_calls: res.tool_calls },
      ]);
      if (effectiveVoiceEnabled && voiceConfig.spoken_replies_enabled && (voiceMode || userVoiceEnabled)) {
        speakFemaleVoice(res.reply, { rate: voiceConfig.speech_rate, pitch: voiceConfig.speech_pitch, enabled: true });
      }
      if (Array.isArray(res.tool_calls)) {
        for (const tc of res.tool_calls) {
          if (tc.tool === "navigate" && tc.route) router.push(tc.route);
        }
      }
    } catch (err: any) {
      setMessages((prev) => [...prev, { role: "assistant", content: `Connection error: ${err.message}` }]);
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    if (pendingPrompt && user) {
      sendMessage(pendingPrompt);
      clearPendingPrompt();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt, user]);

  const startRecognition = (wakeOnly = false) => {
    if (typeof window === "undefined") return;
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setStatusNote("SpeechRecognition requires Chrome/Edge. You can type queries below.");
      return;
    }
    try { recognitionRef.current?.stop(); } catch { /* ignore */ }
    const rec = new SpeechRec();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.continuous = wakeOnly;
    rec.onstart = () => {
      setListening(true);
      setStatusNote(wakeOnly ? 'Listening for "Hey Shree"...' : "Listening for query...");
    };
    rec.onresult = (e: any) => {
      const idx = e.results.length - 1;
      const transcript = e.results[idx][0].transcript.trim();
      if (wakeOnly) {
        if (/hey\s+shree|hi\s+shree|hello\s+shree/i.test(transcript)) {
          setIsOpen(true);
          setVoiceMode(true);
          speakFemaleVoice("Yes, I am listening. How can I assist?");
          const cleaned = transcript.replace(/hey\s+shree|hi\s+shree|hello\s+shree/gi, "").trim();
          if (cleaned.length > 3) sendMessage(cleaned);
        }
      } else {
        setInput(transcript);
        sendMessage(transcript);
      }
    };
    rec.onerror = (e: any) => {
      setStatusNote(`Mic error: ${e.error}. Verify microphone permission.`);
      setListening(false);
    };
    rec.onend = () => {
      setListening(false);
      if (wakeOnly && wakeActive) {
        setTimeout(() => { try { rec.start(); } catch { /* ignore */ } }, 400);
      }
    };
    recognitionRef.current = rec;
    rec.start();
  };

  const stopRecognition = () => {
    setWakeActive(false);
    setListening(false);
    try { recognitionRef.current?.stop(); } catch { /* ignore */ }
    setStatusNote("");
  };

  if (!user) return null;

  return (
    <>
      {!isOpen && (
        <div className="fixed bottom-4 right-4 z-50 flex items-center gap-2">
          {effectiveVoiceEnabled && voiceConfig.wake_word_enabled && (
            <button
              onClick={() => {
                const next = !wakeActive;
                setWakeActive(next);
                if (next) startRecognition(true);
                else stopRecognition();
              }}
              title='Toggle "Hey Shree" microphone listener'
              className={`flex h-9 w-9 items-center justify-center rounded-lg border transition shadow-3d-sm ${
                wakeActive
                  ? "border-blue-400 bg-blue-900/60 text-blue-200"
                  : "border-navy-600/60 bg-navy-850 text-navy-300 hover:border-navy-400 hover:text-white"
              }`}
            >
              {wakeActive ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
            </button>
          )}
          <button onClick={() => setIsOpen(true)} className="sx-btn-primary text-xs py-2 px-3.5">
            <MessageSquare className="h-3.5 w-3.5" />
            Shree Assistant
          </button>
        </div>
      )}

      {isOpen && (
        <div className="fixed bottom-4 right-4 z-50 flex h-[520px] w-[390px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden sx-card-3d">
          <div className="flex items-center justify-between border-b border-navy-600/45 bg-navy-900 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-semibold text-white">Shree AI Assistant</div>
              <div className="font-mono text-[10px] text-navy-400">
                {showHistory ? "Previous chats" : `ctx: ${activeFeature}`}
              </div>
            </div>
            <div className="flex items-center gap-0.5">
              <button
                onClick={startNewChat}
                title="New chat"
                className="rounded-md p-1.5 text-navy-300 hover:bg-navy-800 hover:text-white"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => {
                  const next = !showHistory;
                  setShowHistory(next);
                  if (next) loadHistory();
                }}
                title="Previous conversations"
                className={`rounded-md p-1.5 ${showHistory ? "bg-navy-800 text-blue-300" : "text-navy-300 hover:bg-navy-800 hover:text-white"}`}
              >
                <History className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setVoiceMode(!voiceMode)}
                title="Voice call mode"
                className={`rounded-md p-1.5 ${voiceMode ? "bg-emerald-950/60 text-emerald-300" : "text-navy-300 hover:bg-navy-800 hover:text-white"}`}
              >
                {voiceMode ? <PhoneOff className="h-3.5 w-3.5" /> : <Phone className="h-3.5 w-3.5" />}
              </button>
              <button
                onClick={() => {
                  const next = !userVoiceEnabled;
                  setUserVoiceEnabled(next);
                  if (!next) stopSpeaking();
                }}
                disabled={!voiceConfig.voice_enabled}
                title={voiceConfig.voice_enabled ? (userVoiceEnabled ? "Mute AI voice" : "Unmute AI voice") : "Voice disabled by admin"}
                className="rounded-md p-1.5 text-navy-300 hover:bg-navy-800 hover:text-white disabled:opacity-40"
              >
                {effectiveVoiceEnabled ? <Volume2 className="h-3.5 w-3.5 text-blue-300" /> : <VolumeX className="h-3.5 w-3.5" />}
              </button>
              <button onClick={() => setIsOpen(false)} className="rounded-md p-1.5 text-navy-300 hover:bg-navy-800 hover:text-white">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {showHistory ? (
            <div className="flex-1 overflow-y-auto bg-navy-950/60 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between px-1 pb-1">
                <span className="font-medium text-navy-200">Saved chats ({historyList.length})</span>
                {historyList.length > 0 && (
                  <button onClick={clearAllHistory} className="text-[11px] text-rose-300 hover:underline">
                    Clear all
                  </button>
                )}
              </div>
              {historyLoading ? (
                <div className="py-8 text-center text-navy-400">Loading history...</div>
              ) : historyList.length === 0 ? (
                <div className="py-8 text-center text-navy-400">No previous conversations yet.</div>
              ) : (
                historyList.map((c) => (
                  <div
                    key={c.id}
                    className={`flex items-start justify-between gap-2 rounded-lg border px-3 py-2 transition ${
                      convId === c.id ? "border-blue-400/45 bg-navy-800" : "border-navy-700/50 bg-navy-900/60 hover:border-navy-500"
                    }`}
                  >
                    <button onClick={() => openConversation(c.id)} className="min-w-0 flex-1 text-left">
                      <div className="truncate font-medium text-white">{c.title}</div>
                      <div className="mt-0.5 text-[10px] text-navy-400">
                        {c.active_feature || "general"} · {c.message_count ?? 0} msgs · {formatDateTime(c.updated_at)}
                      </div>
                    </button>
                    <button
                      onClick={() => deleteConversation(c.id)}
                      title="Delete conversation"
                      className="rounded p-1 text-navy-400 hover:bg-rose-950/50 hover:text-rose-300 shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div ref={scrollRef} className="flex-1 space-y-2.5 overflow-y-auto bg-navy-950/60 p-3.5 text-xs">
              {messages.map((m, i) => (
                <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[86%] whitespace-pre-wrap rounded-lg px-3 py-2 leading-relaxed ${
                      m.role === "user"
                        ? "bg-blue-600/25 border border-blue-400/35 text-white"
                        : "bg-navy-850 border border-navy-600/40 text-navy-100"
                    }`}
                  >
                    {m.content}
                    {m.provider && <div className="mt-1 font-mono text-[9.5px] text-navy-400">{m.provider}</div>}
                  </div>
                </div>
              ))}
              {sending && (
                <div className="flex items-center gap-2 text-[11px] text-navy-300">
                  <Loader2 className="h-3 w-3 animate-spin" /> Processing...
                </div>
              )}
            </div>
          )}

          {statusNote && (
            <div className="border-t border-navy-700/60 bg-navy-900 px-3 py-1 font-mono text-[10px] text-blue-300">
              {statusNote}
            </div>
          )}

          <div className="border-t border-navy-600/45 bg-navy-900 p-2.5">
            <div className="flex items-center gap-1.5">
              <button
                disabled={!effectiveVoiceEnabled}
                onClick={() => (listening ? stopRecognition() : startRecognition(false))}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border disabled:opacity-40 ${
                  listening
                    ? "border-rose-400/60 bg-rose-950/60 text-rose-300"
                    : "border-navy-600/60 bg-navy-850 text-navy-200 hover:border-blue-400/50"
                }`}
                title={effectiveVoiceEnabled ? "Voice input" : "AI voice is turned off"}
              >
                {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              </button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && sendMessage()}
                placeholder="Ask a question or command..."
                className="sx-input py-1.5 text-xs"
              />
              <button
                onClick={() => sendMessage()}
                disabled={sending || !input.trim()}
                className="sx-btn-primary h-9 w-9 p-0 shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
