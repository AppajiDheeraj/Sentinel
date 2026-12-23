import { WalletSession } from "../../dashboard/WalletSession";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { themeScript } from "../../dashboard/theme-script";
import "../../dashboard/tokens.css";
import "../../dashboard/dashboard.css";

export const metadata: Metadata = {
  title: "Sentinel",
  description: "AI-assisted purchasing within limits you set.",
  icons: { icon: "/sentinel-cloud.png", apple: "/sentinel-cloud.png" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body><WalletSession>{children}</WalletSession></body>
    </html>
  );
}
