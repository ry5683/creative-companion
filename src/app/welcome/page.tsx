import type { Metadata } from "next";
import { Landing } from "@/components/landing/Landing";
import "./landing.css";

export const metadata: Metadata = {
  title: "Creative Companion: your shoot, ready to post, in your own words",
  description:
    "Export from Lightroom or Resolve, or upload from your phone. A little companion writes the posts in your voice, shows exactly how they'll look, and nothing posts until you approve it.",
  openGraph: {
    title: "Creative Companion",
    description: "Your shoot, ready to post. In your own words.",
    type: "website",
  },
};

/** The public landing page. Hosted, signed-out visitors to "/" are sent here (src/proxy.ts). */
export default function Welcome() {
  return <Landing />;
}
