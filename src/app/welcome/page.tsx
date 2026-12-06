import type { Metadata } from "next";
import { Landing } from "@/components/landing/Landing";
import "./landing.css";

export const metadata: Metadata = {
  title: "Creative Companion: your work, your voice, more time to create",
  description:
    "Creative Companion learns how you tell stories and turns your finished shoots from Lightroom Classic or DaVinci Resolve into posts that sound like you. You approve everything.",
  openGraph: {
    title: "Creative Companion",
    description: "Your work. Your voice. More time to create.",
    type: "website",
  },
};

/** The public landing page. Signed-out visitors to "/" are sent here (src/proxy.ts). */
export default function Welcome() {
  return <Landing />;
}
