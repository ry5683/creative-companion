import { Suspense } from "react";
import { NewHome } from "@/components/home/NewHome";
import { NewHomeShown } from "@/components/home/OldChrome";
import "@/components/home/new-home.css";
import { sans, serif } from "@/components/home/fonts";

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
