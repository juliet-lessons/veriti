import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "VERITY™ — 3D-чат с Верити | GigaChat",
  description: "ИИ-чат с 3D-Верити из Minecraft-хоррора. GigaChat от Сбера, озвучка SaluteSpeech, выбор модели.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body className="bg-zinc-950 text-zinc-100 antialiased">{children}</body>
    </html>
  );
}
