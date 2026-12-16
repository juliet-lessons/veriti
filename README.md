# VERITY™ — 3D-чат с Верити (GigaChat)

Интерактивный чат с 3D-персонажем Верити (жёлтый шарик-смайлик из Minecraft-хоррора ThatMob) на Next.js + React Three Fiber. Нейросеть — GigaChat от Сбера (AI Studio), озвучка — SaluteSpeech (или голос браузера).

## Возможности

- 3D-Верити с настроениями: idle / happy / thinking / creepy / monster / speaking
- 4 характера: Друг, Хоррор, Монстр, Обычный ассистент
- Выбор модели GigaChat и голоса озвучки
- Голосовой ввод (Web Speech API), озвучка ответов (SaluteSpeech через API, иначе — голос браузера)
- История чатов
- Учётные данные и история хранятся локально в браузере

## API-ключ GigaChat

1. Запустите приложение и нажмите **⚙️ Ключ** в шапке.
2. Вставьте ключ AI Studio (начинается с `aisk_`), полученный на https://aistudio.giga.chat/api-keys
3. Ключ хранится только в вашем браузере и уходит на серверный роут `/api`, который обращается к GigaChat.

Можно также задать ключ на сервере через переменную окружения `GIGACHAT_API_KEY`.

## Локальный запуск

```bash
npm install
npm run dev
# http://localhost:3000
```

Для запросов к GigaChat без ключа в настройках создайте `.env.local`:

```
GIGACHAT_API_KEY=aisk_...
```

## Сборка и деплой

- **Серверная версия (полный функционал с GigaChat API):** `npm run build && npm run start` или деплой на Vercel/Render. Все запросы к GigaChat идут через серверный роут `/api?action=chat|models|tts|conversations|health`.
- **Статическая версия для GitHub Pages (`docs/`):** собрано с `NEXT_PUBLIC_STATIC=1` и `NEXT_PUBLIC_BASE_PATH=/veriti` — это демо-режим без сервера (локальные ответы, голос браузера, история в localStorage).

### Публикация на GitHub Pages

GitHub Pages отдаёт статику из папки `docs/` (branch `main`, folder `/docs`). Для пересборки:

```bash
# временно убрать серверный API-роут (он несовместим со static export)
mv src/app/api ../_api_tmp
NEXT_PUBLIC_STATIC=1 NEXT_PUBLIC_BASE_PATH=/veriti npm run build
cp -r out/* docs/       # + файл docs/.nojekyll
mv ../_api_tmp src/app/api
```

## API

Единый роут `/api?action=...`:

- `GET  /api?action=models&apiKey=...` — список моделей GigaChat
- `GET  /api?action=conversations[&id=N]` — история из PostgreSQL (если задан `DATABASE_URL`)
- `GET  /api?action=health`
- `POST /api?action=chat` — `{ text, model, personality, conversationId, apiKey }`
- `POST /api?action=tts` — `{ text, voice, apiKey }` (SaluteSpeech)
- `DELETE /api?action=conversations&id=N`

Без `DATABASE_URL` приложение работает без БД (история — в браузере).
