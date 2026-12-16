import Link from "next/link";
import type { ReactNode } from "react";
import { sans, serif } from "../home/fonts";
import "../home/new-home.css";
import "./new-sign-in.css";

/**
 * Sign-in in the new look (the prototype's Setup boards, first screen):
 * one line of what the app does, the ways in, and a fan of photos beside
 * it. Only for a browser that opened /new-look (app/sign-in/page.tsx); the
 * form and its steps are the same SignInForm as everyone's.
 *
 * The photos are the sample shoot's (public/sample-shoot, CC0), never a
 * photographer's own work.
 */
export function NewSignIn({ children }: { children: ReactNode }) {
  return (
    <div className={`nh-page ${sans.variable} ${serif.variable}`}>
      <div className="nh ns">
        <main className="ns-main">
          <section className="ns-form" aria-labelledby="ns-title">
            <p className="ns-brand">
              <span className="nh-mark" aria-hidden>
                <i />
                <i />
              </span>
              Creative Companion
            </p>
            {children}
            <p className="ns-foot">
              <Link href="/privacy">How your data is handled</Link>
              {" · "}
              <Link href="/welcome">See how it works</Link>
            </p>
          </section>
          <div className="ns-fan" aria-hidden>
            {[2, 1, 4].map((n, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={n} src={`/sample-shoot/${n}.jpg`} alt="" decoding="async" data-at={i} />
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}

/** The first screen's words, above the form. */
export function NewSignInIntro() {
  return (
    <>
      <h1 id="ns-title" className="ns-title">
        Every shoot, told the way you&apos;d tell it.
      </h1>
      <p className="ns-sub">Bring in your photos. Your companion writes the post, the blog and the Reel in your voice.</p>
    </>
  );
}
