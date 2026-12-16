import { randomUUID } from "crypto";

export const GIGACHAT_BASE_URL =
  process.env.GIGACHAT_BASE_URL || "https://api.aistudio.giga.chat/v1";

export const FALLBACK_MODELS = [
  { id: "GigaChat-4-37B-A4B", label: "GigaChat 4 • 37B — быстрый", hint: "Быстрый и умный, для повседневных разговоров" },
  { id: "GigaChat-4-708B-A41B", label: "GigaChat 4 • 708B — флагман", hint: "Самая мощная модель, глубокие рассуждения" },
  { id: "GigaChat-3.5-Omni-435B-A28B", label: "GigaChat 3.5 Omni • 435B", hint: "Мультимодальная, понимает контекст" },
];

export const TTS_VOICES = [
  { id: "May_24000", label: "Мая — женский, тёплый" },
  { id: "Nec_24000", label: "Нестор — мужской, спокойный" },
  { id: "Bys_24000", label: "Борис — мужской, глубокий" },
  { id: "Tur_24000", label: "Тарас — мужской, бодрый" },
  { id: "Ost_24000", label: "Остап — мужской, характерный" },
  { id: "Pon_24000", label: "Поля — женский, мягкий" },
];

export function getApiKey(override?: string | null): string {
  const key = (override && override.trim()) || process.env.GIGACHAT_API_KEY || "";
  return key.trim();
}

export function isAistudioKey(key: string): boolean {
  return key.startsWith("aisk_");
}

// --- OAuth token cache for classic GigaChat keys (Base64 client:secret) ---
let cachedToken: { token: string; expiresAt: number } | null = null;

async function getOAuthToken(apiKey: string, scope = "GIGACHAT_API_PERS"): Promise<string> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + 60_000) return cachedToken.token;
  const res = await fetch("https://ngw.devices.sberbank.ru:9443/api/v2/oauth", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      RqUID: randomUUID(),
      Authorization: `Basic ${apiKey}`,
    },
    body: new URLSearchParams({ scope }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Ошибка авторизации GigaChat (${res.status}): ${text.slice(0, 300)}`);
  }
  const data = (await res.json()) as { access_token: string; expires_at?: number };
  const expiresAt = data.expires_at ? data.expires_at * 1000 : now + 30 * 60 * 1000;
  cachedToken = { token: data.access_token, expiresAt };
  return data.access_token;
}

async function authHeaders(apiKey: string): Promise<Record<string, string>> {
  if (isAistudioKey(apiKey)) {
    return { Authorization: `Bearer ${apiKey}` };
  }
  const token = await getOAuthToken(apiKey);
  return { Authorization: `Bearer ${token}` };
}

export interface ChatMsg {
  role: "system" | "user" | "assistant";
  content: string;
}

export async function fetchModels(apiKey: string): Promise<{ id: string; label: string; hint: string }[]> {
  try {
    const headers = await authHeaders(apiKey);
    const res = await fetch(`${GIGACHAT_BASE_URL}/models`, { headers, cache: "no-store" });
    if (!res.ok) return FALLBACK_MODELS;
    const data = (await res.json()) as { data?: { id: string }[] };
    const ids = (data.data || []).map((m) => m.id).filter(Boolean);
    if (!ids.length) return FALLBACK_MODELS;
    const known: Record<string, { label: string; hint: string }> = {
      "GigaChat-4-37B-A4B": { label: "GigaChat 4 • 37B — быстрый", hint: "Быстрый и умный, для повседневных разговоров" },
      "GigaChat-4-708B-A41B": { label: "GigaChat 4 • 708B — флагман", hint: "Самая мощная модель, глубокие рассуждения" },
      "GigaChat-3.5-Omni-435B-A28B": { label: "GigaChat 3.5 Omni • 435B", hint: "Мультимодальная, понимает контекст" },
      "GigaChat-2-Max": { label: "GigaChat 2 Max", hint: "Классическая мощная модель" },
      "GigaChat-2-Pro": { label: "GigaChat 2 Pro", hint: "Сбалансированная модель" },
      "GigaChat-2-Lite": { label: "GigaChat 2 Lite", hint: "Самая быстрая" },
      "GigaChat-3-Ultra": { label: "GigaChat 3 Ultra", hint: "Флагман предыдущего поколения" },
      GigaChat: { label: "GigaChat", hint: "Стандартная модель" },
    };
    return ids.map((id) => ({
      id,
      label: known[id]?.label || id,
      hint: known[id]?.hint || "Модель GigaChat",
    }));
  } catch {
    return FALLBACK_MODELS;
  }
}

export async function chatCompletion(
  apiKey: string,
  model: string,
  messages: ChatMsg[],
  opts: { temperature?: number; maxTokens?: number } = {}
): Promise<string> {
  const headers = await authHeaders(apiKey);
  const res = await fetch(`${GIGACHAT_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({
      model,
      messages,
      temperature: opts.temperature ?? 0.8,
      max_tokens: opts.maxTokens ?? 1500,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let detail = text.slice(0, 500);
    try {
      const j = JSON.parse(text);
      detail = j?.error?.message || j?.message || detail;
    } catch {}
    throw new Error(`GigaChat API ${res.status}: ${detail}`);
  }
  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) throw new Error("Модель вернула пустой ответ");
  return content;
}

export async function synthesizeSpeech(apiKey: string, text: string, voice: string): Promise<Buffer> {
  const headers = await authHeaders(apiKey);
  const clean = text.replace(/[*_`#>\[\](){}|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 1200);
  const res = await fetch(`${GIGACHAT_BASE_URL}/audio/speech`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({
      model: "SaluteSpeech-Synthesis",
      input: clean,
      voice: voice || "May_24000",
    }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`TTS ${res.status}: ${t.slice(0, 300)}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error("TTS вернул пустой аудиофайл");
  return buf;
}
