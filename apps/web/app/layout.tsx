import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "BaseGuard — container image risk",
  description:
    "Destek dışı base imajlar, silinmiş tag'ler ve bayat container imajları için gerekçeli risk raporu.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
