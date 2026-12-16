import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import { eq, asc, desc, sql } from "drizzle-orm";
import {
  getApiKey,
  chatCompletion,
  fetchModels,
  synthesizeSpeech,
  type ChatMsg,
} from "@/lib/gigachat";
import { getPersonality } from "@/lib/personalities";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/*
 * Единый API-роут: /api?action=...
 *   GET  ?action=models[&apiKey=...]        — список моделей GigaChat
 *   GET  ?action=conversations[&id=...]     — история чатов из БД
 *   GET  ?action=health                     — проверка
 *   POST ?action=chat  {text, model, personality, conversationId, apiKey}
 *   POST ?action=tts   {text, voice, apiKey}
 *   DELETE ?action=conversations&id=...     — удалить чат
 */

export async function GET(req: NextRequest) {
  const action = req.nextUrl.searchParams.get("action") || "health";

  if (action === "models") {
    const override = req.nextUrl.searchParams.get("apiKey") || undefined;
    const apiKey = getApiKey(override);
    if (!apiKey) return NextResponse.json({ models: [], configured: false });
    const models = await fetchModels(apiKey);
    return NextResponse.json({ models, configured: true });
  }

  if (action === "conversations") {
    if (!db) return NextResponse.json({ conversations: [], messages: [] });
    try {
      const idParam = req.nextUrl.searchParams.get("id");
      if (idParam) {
        const id = Number(idParam);
        const rows = await db
          .select()
          .from(messages)
          .where(eq(messages.conversationId, id))
          .orderBy(asc(messages.id));
        return NextResponse.json({ messages: rows });
      }
      const list = await db
        .select()
        .from(conversations)
        .orderBy(desc(conversations.updatedAt))
        .limit(30);
      return NextResponse.json({ conversations: list });
    } catch {
      return NextResponse.json({ conversations: [], messages: [] });
    }
  }

  try {
    if (action === "health") {
      if (!db) return Response.json({ ok: true, db: false });
      await db.execute(sql`select 1`);
      return Response.json({ ok: true, db: true });
    }
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }

  return NextResponse.json({ error: "Неизвестное действие" }, { status: 404 });
}

export async function POST(req: NextRequest) {
  const action = req.nextUrl.searchParams.get("action") || "";

  if (action === "tts") {
    try {
      const body = await req.json().catch(() => ({}));
      const text: string = String(body.text || "").trim();
      const voice: string = String(body.voice || "May_24000");
      const apiKey = getApiKey(body.apiKey);
      if (!text) return NextResponse.json({ error: "Пустой текст" }, { status: 400 });
      if (!apiKey) return NextResponse.json({ error: "Нет ключа" }, { status: 401 });
      const audio = await synthesizeSpeech(apiKey, text, voice);
      return new NextResponse(new Uint8Array(audio), {
        headers: {
          "Content-Type": "audio/mpeg",
          "Cache-Control": "no-store",
          "Content-Length": String(audio.length),
        },
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Ошибка TTS";
      return NextResponse.json({ error: msg }, { status: 500 });
    }
  }

  if (action === "chat") {
    try {
      const body = await req.json().catch(() => ({}));
      const userText: string = String(body.text || "").trim();
      const model: string = String(body.model || "GigaChat-4-37B-A4B");
      const personalityId: string = String(body.personality || "verity-friend");
      const apiKey = getApiKey(body.apiKey);
      let conversationId: number | null = body.conversationId ? Number(body.conversationId) : null;

      if (!userText) return NextResponse.json({ error: "Пустое сообщение" }, { status: 400 });
      if (!apiKey) {
        return NextResponse.json(
          {
            error:
              "Не задан ключ GigaChat. Укажите ключ AI Studio в настройках или в переменной окружения GIGACHAT_API_KEY.",
          },
          { status: 401 }
        );
      }

      const personality = getPersonality(personalityId);

      let history: ChatMsg[] = [];
      if (conversationId && db) {
        try {
          const rows = await db
            .select()
            .from(messages)
            .where(eq(messages.conversationId, conversationId))
            .orderBy(asc(messages.id))
            .limit(40);
          history = rows
            .filter((r) => r.role === "user" || r.role === "assistant")
            .map((r) => ({ role: r.role as "user" | "assistant", content: r.content }));
        } catch {
          history = [];
        }
      }

      const payload: ChatMsg[] = [
        { role: "system", content: personality.system },
        ...history.slice(-20),
        { role: "user", content: userText },
      ];

      const reply = await chatCompletion(apiKey, model, payload);

      try {
        if (db) {
          if (!conversationId) {
            const [conv] = await db
              .insert(conversations)
              .values({
                title: userText.slice(0, 48) || "Новый чат",
                model,
                personality: personalityId,
              })
              .returning();
            conversationId = conv.id;
          }
          await db.insert(messages).values({ conversationId, role: "user", content: userText });
          await db.insert(messages).values({ conversationId, role: "assistant", content: reply });
          await db
            .update(conversations)
            .set({ updatedAt: new Date(), model, personality: personalityId })
            .where(eq(conversations.id, conversationId));
        }
      } catch {
        // БД недоступна — не блокируем ответ
      }

      return NextResponse.json({ reply, conversationId });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Внутренняя ошибка";
      return NextResponse.json({ error: msg }, { status: 500 });
    }
  }

  return NextResponse.json({ error: "Неизвестное действие" }, { status: 404 });
}

export async function DELETE(req: NextRequest) {
  const action = req.nextUrl.searchParams.get("action") || "";
  if (action !== "conversations") return NextResponse.json({ error: "Неизвестное действие" }, { status: 404 });
  if (!db) return NextResponse.json({ ok: true });
  try {
    const idParam = req.nextUrl.searchParams.get("id");
    if (!idParam) return NextResponse.json({ error: "Нет id" }, { status: 400 });
    const id = Number(idParam);
    await db.delete(messages).where(eq(messages.conversationId, id));
    await db.delete(conversations).where(eq(conversations.id, id));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Ошибка" }, { status: 500 });
  }
}
