import BanEnforcer from "@/components/BanEnforcer";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CodeRank — Community Coding Assessment Platform",
  description: "Collaborative coding tasks, multi-language question bank, live video rooms, program chat, and unified points leaderboards.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <BanEnforcer />
        {children}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
