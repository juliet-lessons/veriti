"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { PERSONALITIES } from "@/lib/personalities";
import { TTS_VOICES, FALLBACK_MODELS } from "@/lib/gigachat-client";
import { localReply, localConvList, saveLocalConvList } from "@/lib/local-verity";
import type { VerityMood } from "./Verity3D";

const Verity3D = dynamic(() => import("./Verity3D"), { ssr: false });
const STATIC_MODE = process.env.NEXT_PUBLIC_STATIC === "1";

interface Msg {
  id: number;
  role: "user" | "assistant";
  content: string;
}

interface Conv {
  id: number;
  title: string;
  model: string;
  personality: string;
  updatedAt: string;
}

interface ModelOpt {
  id: string;
  label: string;
  hint: string;
}

const MOOD_LABEL: Record<VerityMood, string> = {
  idle: "Верити наблюдает…",
  happy: "Верити улыбается 🙂",
  thinking: "Верити думает…",
  creepy: "Верити что-то знает 👀",
  monster: "Верити в истинной форме 👹",
  speaking: "Верити говорит…",
};

function detectMood(reply: string, personality: string): VerityMood {
  const t = reply.toLowerCase();
  if (personality === "verity-monster") return "monster";
  if (/монстр|страш|убий|кровь|смерть|кошмар|призрак|тьма|он смотрит|я знаю|я видел|не выходи|три дня/.test(t)) return "creepy";
  if (personality === "verity-horror") return Math.random() > 0.4 ? "creepy" : "happy";
  if (/привет|рад|отлично|класс|супер|молодец|хорошо|помогу|давай|друг/.test(t)) return "happy";
  return "idle";
}

export default function ChatApp() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [model, setModel] = useState("GigaChat-4-37B-A4B");
  const [models, setModels] = useState<ModelOpt[]>(FALLBACK_MODELS);
  const [personality, setPersonality] = useState("verity-friend");
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [mood, setMood] = useState<VerityMood>("idle");
  const [speaking, setSpeaking] = useState(false);
  const [voice, setVoice] = useState("May_24000");
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [apiKey, setApiKey] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [convs, setConvs] = useState<Conv[]>([]);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [keyStatus, setKeyStatus] = useState("");

  const scrollRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const idCounter = useRef(1000);

  // --- load settings ---
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem("verity-settings") || "{}");
      if (s.model) setModel(s.model);
      if (s.personality) setPersonality(s.personality);
      if (s.voice) setVoice(s.voice);
      if (typeof s.autoSpeak === "boolean") setAutoSpeak(s.autoSpeak);
      if (s.apiKey) setApiKey(s.apiKey);
      const saved = JSON.parse(localStorage.getItem("verity-msgs") || "[]");
      if (Array.isArray(saved) && saved.length) setMessages(saved);
    } catch {}
  }, []);

  useEffect(() => {
    localStorage.setItem(
      "verity-settings",
      JSON.stringify({ model, personality, voice, autoSpeak, apiKey })
    );
  }, [model, personality, voice, autoSpeak, apiKey]);

  useEffect(() => {
    localStorage.setItem("verity-msgs", JSON.stringify(messages.slice(-60)));
  }, [messages]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  // --- models ---
  const loadModels = useCallback(async (key?: string) => {
    if (STATIC_MODE) return;
    try {
      const q = key ? `&apiKey=${encodeURIComponent(key)}` : "";
      const res = await fetch(`/api?action=models${q}`);
      const data = await res.json();
      if (data.models?.length) {
        setModels(data.models);
        if (!data.models.some((m: ModelOpt) => m.id === model)) setModel(data.models[0].id);
      }
    } catch {}
  }, [model]);

  useEffect(() => {
    loadModels(apiKey || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- TTS ---
  const stopSpeaking = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  }, []);

  const speak = useCallback(
    async (text: string) => {
      stopSpeaking();
      const clean = text.replace(/[*_`#>\[\](){}|]/g, " ").replace(/\s+/g, " ").trim();
      if (!clean) return;
      setSpeaking(true);
      setMood((m) => (m === "thinking" ? m : "speaking"));
      if (STATIC_MODE) {
        fallbackSpeak(clean);
        return;
      }
      try {
        const res = await fetch("/api?action=tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: clean.slice(0, 900), voice, apiKey: apiKey || undefined }),
        });
        if (!res.ok) throw new Error("tts failed");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onended = () => {
          setSpeaking(false);
          URL.revokeObjectURL(url);
        };
        audio.onerror = () => {
          setSpeaking(false);
          fallbackSpeak(clean);
        };
        await audio.play();
      } catch {
        fallbackSpeak(clean);
      }
    },
    [voice, apiKey, stopSpeaking]
  );

  function fallbackSpeak(text: string) {
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "ru-RU";
      u.rate = 1;
      const ru = window.speechSynthesis.getVoices().find((v) => v.lang.startsWith("ru"));
      if (ru) u.voice = ru;
      u.onend = () => setSpeaking(false);
      u.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(u);
    } catch {
      setSpeaking(false);
    }
  }

  // --- send ---
  async function send(textArg?: string) {
    const text = (textArg ?? input).trim();
    if (!text || loading) return;
    setError("");
    stopSpeaking();
    const userMsg: Msg = { id: ++idCounter.current, role: "user", content: text };
    setMessages((m) => [...m, userMsg]);
    setInput("");
    setLoading(true);
    setMood("thinking");
    try {
      if (STATIC_MODE) {
        await new Promise((r) => setTimeout(r, 550));
        const reply = localReply(text, personality);
        const assistantMsg: Msg = { id: ++idCounter.current, role: "assistant", content: reply };
        setMessages((m) => [...m, assistantMsg]);
        try {
          const list = localConvList();
          let conv = list.find((c: any) => c.id === conversationId);
          if (!conv) {
            const newId = Date.now();
            conv = { id: newId, title: text.slice(0, 48), model, personality, updatedAt: new Date().toISOString(), messages: [] };
            list.unshift(conv);
            setConversationId(newId);
          }
          conv.messages.push({ role: "user", content: text }, { role: "assistant", content: reply });
          conv.updatedAt = new Date().toISOString();
          conv.model = model;
          conv.personality = personality;
          saveLocalConvList(list);
        } catch {}
        setMood(detectMood(reply, personality));
        if (autoSpeak) setTimeout(() => speak(reply), 150);
        return;
      }
      const res = await fetch("/api?action=chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          model,
          personality,
          conversationId,
          apiKey: apiKey || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Ошибка GigaChat");
      if (data.conversationId) setConversationId(data.conversationId);
      const reply: string = data.reply;
      const assistantMsg: Msg = { id: ++idCounter.current, role: "assistant", content: reply };
      setMessages((m) => [...m, assistantMsg]);
      const nextMood = detectMood(reply, personality);
      setMood(nextMood);
      if (autoSpeak) {
        // keep mood while speaking
        setTimeout(() => speak(reply), 150);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Что-то пошло не так");
      setMood("idle");
    } finally {
      setLoading(false);
    }
  }

  // --- mic ---
  function toggleMic() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setError("Распознавание речи не поддерживается в этом браузере. Попробуйте Chrome.");
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const rec = new SR();
    rec.lang = "ru-RU";
    rec.interimResults = true;
    rec.continuous = false;
    recognitionRef.current = rec;
    rec.onresult = (e: any) => {
      let transcript = "";
      for (let i = 0; i < e.results.length; i++) transcript += e.results[i][0].transcript;
      setInput(transcript);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.start();
    setListening(true);
  }

  // --- history ---
  async function loadHistory() {
    if (STATIC_MODE) {
      setConvs(
        localConvList().map((c: any) => ({
          id: c.id,
          title: c.title,
          model: c.model,
          personality: c.personality,
          updatedAt: c.updatedAt,
        }))
      );
      return;
    }
    try {
      const res = await fetch("/api?action=conversations");
      const data = await res.json();
      setConvs(data.conversations || []);
    } catch {}
  }

  async function openConv(id: number) {
    if (STATIC_MODE) {
      const conv = localConvList().find((c: any) => c.id === id);
      if (conv) {
        const rows = (conv.messages || []).map((r: any, i: number) => ({
          id: 100000 + i,
          role: r.role as "user" | "assistant",
          content: r.content,
        }));
        setMessages(rows);
        setConversationId(id);
        setShowHistory(false);
        const last = rows[rows.length - 1];
        if (last?.role === "assistant") setMood(detectMood(last.content, personality));
      }
      return;
    }
    try {
      const res = await fetch(`/api?action=conversations&id=${id}`);
      const data = await res.json();
      const rows = (data.messages || []).map((r: any) => ({
        id: r.id,
        role: r.role as "user" | "assistant",
        content: r.content,
      }));
      setMessages(rows);
      setConversationId(id);
      setShowHistory(false);
      const last = rows[rows.length - 1];
      if (last?.role === "assistant") setMood(detectMood(last.content, personality));
    } catch {}
  }

  async function deleteConv(id: number) {
    if (STATIC_MODE) {
      saveLocalConvList(localConvList().filter((c: any) => c.id !== id));
      if (conversationId === id) {
        setConversationId(null);
        setMessages([]);
      }
      loadHistory();
      return;
    }
    await fetch(`/api?action=conversations&id=${id}`, { method: "DELETE" });
    if (conversationId === id) {
      setConversationId(null);
      setMessages([]);
    }
    loadHistory();
  }

  function newChat() {
    stopSpeaking();
    setMessages([]);
    setConversationId(null);
    setMood("idle");
    setError("");
  }

  async function testKey() {
    if (STATIC_MODE) {
      setKeyStatus("На GitHub Pages работает локальный демо-режим — ключ GigaChat здесь не используется.");
      return;
    }
    setKeyStatus("Проверяю…");
    try {
      const res = await fetch(`/api?action=models&apiKey=${encodeURIComponent(apiKey)}`);
      const data = await res.json();
      if (data.configured && data.models?.length) {
        setModels(data.models);
        setKeyStatus(`✅ Ключ работает. Доступно моделей: ${data.models.length}`);
      } else {
        setKeyStatus("❌ Ключ не подошёл. Проверьте, что скопировали его целиком.");
      }
    } catch {
      setKeyStatus("❌ Ошибка сети при проверке ключа.");
    }
  }

  const currentModel = models.find((m) => m.id === model);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col">
      {/* Header */}
      <header className="border-b border-zinc-800 bg-zinc-900/80 sticky top-0 z-30 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-3 mr-auto">
            <div className="w-10 h-10 rounded-full bg-yellow-400 border-4 border-zinc-950 shadow-[0_0_24px_rgba(250,204,21,0.5)] flex items-center justify-center text-lg select-none">
              🙂
            </div>
            <div>
              <h1 className="font-black text-lg leading-none tracking-tight">
                VERITY<span className="text-yellow-400">™</span>
              </h1>
              <p className="text-[11px] text-zinc-400 leading-none mt-1">
                3D-чат с Верити • GigaChat от Сбера{STATIC_MODE ? " • демо" : ""}
              </p>
            </div>
          </div>

          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="bg-zinc-800 border border-zinc-700 rounded-lg px-2 py-2 text-xs max-w-[220px] outline-none focus:border-yellow-400"
            title="Выбор модели GigaChat"
          >
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            value={personality}
            onChange={(e) => setPersonality(e.target.value)}
            className="bg-zinc-800 border border-zinc-700 rounded-lg px-2 py-2 text-xs outline-none focus:border-yellow-400"
            title="Характер Верити"
          >
            {PERSONALITIES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.emoji} {p.name}
              </option>
            ))}
          </select>

          <button
            onClick={() => {
              setShowHistory(true);
              loadHistory();
            }}
            className="bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg px-3 py-2 text-xs"
          >
            🕘 История
          </button>
          <button
            onClick={newChat}
            className="bg-yellow-400 hover:bg-yellow-300 text-zinc-950 font-bold rounded-lg px-3 py-2 text-xs"
          >
            + Новый чат
          </button>
          <button
            onClick={() => setShowSettings(true)}
            className="bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg px-3 py-2 text-xs"
          >
            ⚙️ Ключ
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl mx-auto w-full px-4 py-4 grid gap-4 lg:grid-cols-[400px_1fr]">
        {/* Left: 3D Verity */}
        <aside className="flex flex-col gap-3">
          <div className="relative rounded-2xl border border-zinc-800 bg-zinc-900 overflow-hidden">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,#1c2a12_0%,#09090b_70%)]" />
            <div className="relative h-[340px] sm:h-[380px]">
              <Verity3D mood={speaking ? "speaking" : mood} speaking={speaking} />
            </div>
            <div className="relative px-4 pb-4 -mt-6">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    speaking ? "bg-green-400 animate-pulse" : loading ? "bg-yellow-400 animate-pulse" : "bg-zinc-500"
                  }`}
                />
                <p className="text-sm font-semibold">{MOOD_LABEL[speaking ? "speaking" : mood]}</p>
              </div>
              <p className="text-xs text-zinc-400 mt-1">
                {currentModel?.hint || "Модель GigaChat"} • {PERSONALITIES.find((p) => p.id === personality)?.description}
              </p>
            </div>
          </div>

          {/* Voice panel */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
            <h2 className="font-bold text-sm mb-3">🔊 Озвучка Верити</h2>
            <label className="text-xs text-zinc-400 block mb-1">Голос SaluteSpeech</label>
            <select
              value={voice}
              onChange={(e) => setVoice(e.target.value)}
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-2 py-2 text-sm outline-none focus:border-yellow-400 mb-3"
            >
              {TTS_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-sm cursor-pointer mb-3">
              <input
                type="checkbox"
                checked={autoSpeak}
                onChange={(e) => setAutoSpeak(e.target.checked)}
                className="w-4 h-4 accent-yellow-400"
              />
              Озвучивать каждый ответ автоматически
            </label>
            <div className="flex gap-2">
              <button
                onClick={() => speak("Привет! Я Верити. Я знаю всё о твоём мире. Спроси меня о чём угодно.")}
                className="flex-1 bg-yellow-400 hover:bg-yellow-300 text-zinc-950 font-bold rounded-lg px-3 py-2 text-xs"
              >
                ▶ Тест голоса
              </button>
              <button
                onClick={stopSpeaking}
                disabled={!speaking}
                className="flex-1 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 border border-zinc-700 rounded-lg px-3 py-2 text-xs"
              >
                ⏹ Стоп
              </button>
            </div>
            <p className="text-[11px] text-zinc-500 mt-3 leading-relaxed">
              Озвучка — SaluteSpeech от Сбера через AI Studio. Если синтез недоступен, Верити
              заговорит голосом браузера.
            </p>
          </div>

          {/* About */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4 text-xs text-zinc-400 leading-relaxed">
            <h2 className="font-bold text-sm text-zinc-200 mb-2">Кто такой Верити?</h2>
            <p>
              Верити — жёлтый шарик-смайлик, ИИ-ассистент из Minecraft-хоррора ThatMob (2026).
              Сначала он дружелюбно помогает и «знает всё», но со временем становится жутким и
              превращается в монстра. Попробуй режим «Хоррор» — он знает о тебе больше, чем ты
              рассказывал.
            </p>
          </div>
        </aside>

        {/* Right: chat */}
        <section className="flex flex-col rounded-2xl border border-zinc-800 bg-zinc-900 overflow-hidden min-h-[520px]">
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4 max-h-[calc(100vh-220px)] min-h-[380px]">
            {messages.length === 0 && (
              <div className="h-full flex flex-col items-center justify-center text-center py-10">
                <div className="w-20 h-20 rounded-full bg-yellow-400 border-4 border-zinc-950 shadow-[0_0_40px_rgba(250,204,21,0.45)] flex items-center justify-center text-4xl mb-4 animate-bounce">
                  🙂
                </div>
                <h2 className="text-xl font-black">Привет! Я Верити</h2>
                <p className="text-sm text-zinc-400 mt-2 max-w-sm">
                  Я появился из коробки в твоём мире и теперь всегда рядом. Спроси меня о чём угодно —
                  я знаю всё. Нажми 🎤, чтобы говорить голосом.
                </p>
                <div className="flex flex-wrap gap-2 mt-5 justify-center">
                  {["Кто ты?", "Что ты знаешь обо мне?", "Расскажи про Minecraft", "Ты меня пугаешь"].map((q) => (
                    <button
                      key={q}
                      onClick={() => send(q)}
                      className="bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-full px-3 py-1.5 text-xs"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-yellow-400 text-zinc-950 rounded-br-md"
                      : "bg-zinc-800 border border-zinc-700 rounded-bl-md"
                  }`}
                >
                  {m.role === "assistant" && (
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <span className="w-4 h-4 rounded-full bg-yellow-400 inline-flex items-center justify-center text-[10px]">
                        🙂
                      </span>
                      <span className="text-[11px] font-bold text-yellow-400">Верити</span>
                    </div>
                  )}
                  {m.content}
                  {m.role === "assistant" && (
                    <div className="flex gap-2 mt-2">
                      <button
                        onClick={() => speak(m.content)}
                        className="text-[11px] bg-zinc-700 hover:bg-zinc-600 rounded-md px-2 py-1"
                      >
                        🔊 Слушать
                      </button>
                      <button
                        onClick={() => {
                          navigator.clipboard?.writeText(m.content);
                          setCopiedId(m.id);
                          setTimeout(() => setCopiedId(null), 1500);
                        }}
                        className="text-[11px] bg-zinc-700 hover:bg-zinc-600 rounded-md px-2 py-1"
                      >
                        {copiedId === m.id ? "✅ Скопировано" : "📋 Копия"}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {loading && (
              <div className="flex justify-start">
                <div className="bg-zinc-800 border border-zinc-700 rounded-2xl rounded-bl-md px-4 py-3 flex items-center gap-2">
                  <span className="w-4 h-4 rounded-full bg-yellow-400 inline-flex items-center justify-center text-[10px] animate-pulse">
                    🙂
                  </span>
                  <span className="flex gap-1">
                    <span className="w-1.5 h-1.5 bg-zinc-400 rounded-full animate-bounce" />
                    <span className="w-1.5 h-1.5 bg-zinc-400 rounded-full animate-bounce [animation-delay:0.15s]" />
                    <span className="w-1.5 h-1.5 bg-zinc-400 rounded-full animate-bounce [animation-delay:0.3s]" />
                  </span>
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="mx-4 mb-2 bg-red-950/60 border border-red-800 text-red-200 text-xs rounded-lg px-3 py-2">
              ⚠️ {error}
            </div>
          )}

          <div className="border-t border-zinc-800 p-3">
            <div className="flex gap-2">
              <button
                onClick={toggleMic}
                title="Голосовой ввод"
                className={`rounded-xl px-3 py-3 border text-lg transition ${
                  listening
                    ? "bg-red-500 border-red-400 text-white animate-pulse"
                    : "bg-zinc-800 border-zinc-700 hover:bg-zinc-700"
                }`}
              >
                {listening ? "🔴" : "🎤"}
              </button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && send()}
                placeholder={listening ? "Слушаю… говорите!" : "Напиши Верити… (Enter — отправить)"}
                className="flex-1 bg-zinc-800 border border-zinc-700 rounded-xl px-4 py-3 text-sm outline-none focus:border-yellow-400"
                disabled={loading}
              />
              <button
                onClick={() => send()}
                disabled={loading || !input.trim()}
                className="bg-yellow-400 hover:bg-yellow-300 disabled:opacity-40 text-zinc-950 font-black rounded-xl px-5 py-3 text-sm"
              >
                {loading ? "…" : "➤"}
              </button>
            </div>
            <p className="text-[11px] text-zinc-500 mt-2 text-center">
              Модель: {model} •{" "}
              {STATIC_MODE
                ? "демо-режим на GitHub Pages • голос браузера • история хранится в браузере"
                : "Верити отвечает голосом SaluteSpeech • История сохраняется в базу"}
            </p>
          </div>
        </section>
      </main>

      {/* Settings modal */}
      {showSettings && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={() => setShowSettings(false)}>
          <div className="bg-zinc-900 border border-zinc-700 rounded-2xl max-w-md w-full p-5" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-black text-lg mb-1">⚙️ Ключ GigaChat AI Studio</h2>
            <p className="text-xs text-zinc-400 mb-3 leading-relaxed">
              Ключ берётся на{" "}
              <a href="https://aistudio.giga.chat/api-keys" target="_blank" rel="noreferrer" className="text-yellow-400 underline">
                aistudio.giga.chat/api-keys
              </a>
              . Он хранится только в твоём браузере и отправляется на сервер с каждым запросом.
              Если поле пустое — используется ключ из .env сервера.
            </p>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="aisk_…"
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm outline-none focus:border-yellow-400 mb-2"
            />
            {keyStatus && <p className="text-xs mb-2">{keyStatus}</p>}
            <div className="flex gap-2">
              <button onClick={testKey} className="flex-1 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg px-3 py-2 text-xs">
                Проверить ключ
              </button>
              <button
                onClick={() => setShowSettings(false)}
                className="flex-1 bg-yellow-400 hover:bg-yellow-300 text-zinc-950 font-bold rounded-lg px-3 py-2 text-xs"
              >
                Сохранить
              </button>
            </div>
          </div>
        </div>
      )}

      {/* History drawer */}
      {showHistory && (
        <div className="fixed inset-0 bg-black/70 z-50 flex justify-end" onClick={() => setShowHistory(false)}>
          <div className="bg-zinc-900 border-l border-zinc-700 w-full max-w-sm h-full overflow-y-auto p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-black text-lg">🕘 История чатов</h2>
              <button onClick={() => setShowHistory(false)} className="bg-zinc-800 rounded-lg px-3 py-1.5 text-xs">
                ✕
              </button>
            </div>
            {convs.length === 0 && <p className="text-sm text-zinc-500">Пока пусто. Начни первый разговор!</p>}
            <div className="space-y-2">
              {convs.map((c) => (
                <div key={c.id} className="bg-zinc-800 border border-zinc-700 rounded-xl p-3 flex items-start gap-2">
                  <button onClick={() => openConv(c.id)} className="flex-1 text-left">
                    <p className="text-sm font-semibold truncate">{c.title}</p>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      {c.model} • {new Date(c.updatedAt).toLocaleString("ru-RU")}
                    </p>
                  </button>
                  <button onClick={() => deleteConv(c.id)} className="text-red-400 text-xs px-2 py-1 hover:bg-zinc-700 rounded-lg">
                    🗑
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
