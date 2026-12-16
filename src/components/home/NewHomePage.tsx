import { Inter, Source_Serif_4 } from "next/font/google";
import { Suspense } from "react";
import { NewHome } from "@/components/home/NewHome";
import { NewHomeShown } from "@/components/home/OldChrome";
import "@/components/home/new-home.css";

// The new look's typefaces (chosen 14 Dec): Inter for everything you read and press, Source Serif 4 for the headline and
// Companion's voice. Not fetched ahead unless the new Home is shown.
const sans = Inter({ subsets: ["latin"], variable: "--font-nh-sans", display: "swap", preload: false });
const serif = Source_Serif_4({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-nh-serif", display: "swap", preload: false });

/** The new Home with its page frame: used by "/" when it is on for everyone, and by /new-home. */
export function NewHomePage() {
  return (
    <div className={`nh-page ${sans.variable} ${serif.variable}`}>
      <NewHomeShown />
      {/* It reads ?shoot= from the address, which isn't known while prerendering. */}
      <Suspense fallback={null}>
        <NewHome />
      </Suspense>
    </div>
  );
}
