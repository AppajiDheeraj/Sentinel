import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./wallet.css";

export const metadata: Metadata = {
  title: "Wallet setup · Sentinel",
  description: "AI-assisted purchasing within limits you set.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
