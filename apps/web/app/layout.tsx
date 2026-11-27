import { brand } from "@agriex/shared";
import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import "./globals.css";

// One variable font, subset to Latin. Indic scripts (Noto Sans Devanagari/Odia, ...)
// get added per locale so nobody downloads glyphs they won't render.
const sans = Geist({ variable: "--font-sans", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Agriex", template: "%s · Agriex" },
  description: "Field-level advice, roadmaps and data for farmers.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: brand.background },
    { media: "(prefers-color-scheme: dark)", color: brand.darkBackground },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
