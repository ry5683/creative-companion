import { Instrument_Serif } from "next/font/google";
import { Suspense } from "react";
import { NewHome } from "@/components/home/NewHome";
import { NewHomeShown } from "@/components/home/OldChrome";
import "@/components/home/new-home.css";

// The new Home's headline and the companion's voice. Not fetched ahead unless the new Home is shown.
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-instrument-serif", display: "swap", preload: false });

/** The new Home with its page frame: used by "/" when it is on for everyone, and by /new-home. */
export function NewHomePage() {
  return (
    <div className={`nh-page ${serif.variable}`}>
      <NewHomeShown />
      {/* It reads ?shoot= from the address, which isn't known while prerendering. */}
      <Suspense fallback={null}>
        <NewHome />
      </Suspense>
    </div>
  );
}
