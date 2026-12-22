import type { Metadata, Viewport } from "next";
import { Geist_Mono, Hanken_Grotesk, Nothing_You_Could_Do } from "next/font/google";
import type { ReactNode } from "react";
import "../../landing/menu.css";
import "../../landing/hero.css";
import "../../landing/footer.css";
import "../../landing/bento.css";
import "../../landing/faq.css";

const sans = Hanken_Grotesk({ subsets: ["latin"], variable: "--font-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });
const hand = Nothing_You_Could_Do({ subsets: ["latin"], weight: "400", variable: "--font-hand" });

export const metadata: Metadata = {
  title: "Sentinel",
  description: "AI-assisted purchasing within limits you set.",
  icons: { icon: "/sentinel-cloud.png", apple: "/sentinel-cloud.png" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function LandingLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} ${hand.variable}`}>
      <body>{children}</body>
    </html>
  );
}
