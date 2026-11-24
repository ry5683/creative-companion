import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AccountBar } from "@/components/AccountBar";
import "./globals.css";

export const metadata: Metadata = {
  title: "Creative Companion",
  description: "Turn a wedding you photographed into reviewed marketing drafts.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-stone-50 text-stone-900 antialiased">
        <AccountBar />
        {children}
      </body>
    </html>
  );
}
