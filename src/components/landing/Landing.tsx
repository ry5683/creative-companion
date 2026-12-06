import Link from "next/link";
import type { ReactNode } from "react";
import { CompanionMark } from "@/components/icons";
import { DEMO_SHOOTS } from "@/lib/demo";
import { CountVisit } from "./CountVisit";
import { DemoBox } from "./DemoBox";
import { EarlyAccess } from "./EarlyAccess";
import { Pricing } from "./Pricing";

/**
 * The public landing page, for visitors who aren't signed in (src/proxy.ts
 * sends them here from "/"). Server-rendered and static, so it loads fast:
 * only the demo and the early-access form run code in the browser.
 *
 * Every claim about Lightroom and Resolve matches docs/lightroom-plugin.md
 * and docs/resolve-script.md, and every privacy claim matches /privacy.
 * Change them together.
 */

/** A numbered step in "How it works". */
function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="cc-land-step">
      <span className="cc-land-num" aria-hidden>
        {n}
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
    </li>
  );
}

function Section({ id, eyebrow, title, children }: { id: string; eyebrow: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="cc-land-section" aria-labelledby={`${id}-title`}>
      <p className="cc-land-eyebrow">{eyebrow}</p>
      <h2 id={`${id}-title`} className="cc-land-h2">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function Landing() {
  // The demo's shoots, without their example answers: those come from the server only when needed.
  const shoots = DEMO_SHOOTS.map(({ id, label, facts, generic }) => ({ id, label, facts, generic }));
  return (
    <div className="cc-land" data-landing="">
      <CountVisit />
      <header className="cc-land-top">
        <Link href="/welcome" className="cc-land-brand" aria-label="Creative Companion">
          <CompanionMark className="h-[30px] w-[30px]" />
          <span>Creative Companion</span>
        </Link>
        <nav className="cc-land-nav" aria-label="Page">
          <a href="#how">How it works</a>
          <a href="#demo">Try it</a>
          <a href="#pricing">Pricing</a>
          <a href="#privacy">Privacy</a>
        </nav>
        <Link href="/sign-in" className="cc-b cc-b-ghost cc-b-sm">
          Sign in
        </Link>
      </header>

      <main>
        <section className="cc-land-hero" aria-labelledby="hero-title">
          <div className="cc-land-hero-copy">
            <h1 id="hero-title" className="cc-land-h1">
              Your work. Your voice. More time to create.
            </h1>
            <p className="cc-land-lede">
              Creative Companion learns how you tell stories and helps turn your finished shoots into content that sounds
              like you.
            </p>
            <div className="cc-land-ctas">
              <a href="#demo" className="cc-b cc-b-pri">
                Try it, no sign-up
              </a>
              <a href="#early-access" className="cc-b">
                Request early access
              </a>
            </div>
            <p className="cc-land-tag">Right beside you, every shoot.</p>
          </div>
          <div className="cc-land-hero-art" aria-hidden>
            <CompanionMark className="cc-land-mark" draw />
          </div>
        </section>

        <Section id="how" eyebrow="How it works" title="From your edit to posts you approve">
          <ol className="cc-land-steps">
            <Step n={1} title="Finish your edit where you already work">
              The Lightroom Classic plugin follows the session you start, and the DaVinci Resolve Studio script sends the
              timeline you choose. No plugin? Drop photos into the browser.
            </Step>
            <Step n={2} title="Your companion drafts in your voice">
              A social post for Instagram, Facebook, X, Threads, LinkedIn or Bluesky, a blog post for your site, and a
              TikTok script, written from your picks, your notes and your markers.
            </Step>
            <Step n={3} title="You review, tweak and approve">
              Change a word or say what&apos;s off and it rewrites. Nothing is ever posted for you: you copy it, or send it
              to your phone and post it yourself.
            </Step>
          </ol>
        </Section>

        <Section id="demo" eyebrow="Try it" title="Generic AI, or you?">
          <p className="cc-land-p">
            Pick a made-up shoot and paste one caption you wrote. You&apos;ll see what a generic assistant writes beside
            a caption in your voice. No account needed, and nothing you paste is kept.
          </p>
          <DemoBox shoots={shoots} />
        </Section>

        <Section id="tools" eyebrow="Works with your tools" title="Lightroom Classic and DaVinci Resolve">
          <div className="cc-land-grid">
            <article className="cc-card cc-land-tool">
              <h3>Lightroom Classic plugin</h3>
              <ul>
                <li>Does nothing until you choose Start session, and stops when you stop it.</li>
                <li>Sends your ratings, picks, keywords, captions and titles, which tell the companion what mattered.</li>
                <li>
                  Sends small JPEG copies of your picks and 4 or 5 star photos, up to 12 a shoot, with location and face
                  data removed. RAW files never leave your computer.
                </li>
              </ul>
            </article>
            <article className="cc-card cc-land-tool">
              <h3>DaVinci Resolve Studio script</h3>
              <ul>
                <li>Sends nothing until you press Send this timeline. Resolve Studio on a Mac.</li>
                <li>Sends your clips in order with your marker names and notes, which it reads like your own notes.</li>
                <li>Adds up to 12 small stills taken at your markers. The video itself is never sent.</li>
              </ul>
            </article>
          </div>
        </Section>

        <Section id="learns" eyebrow="It learns you" title="It gets better every time you review">
          <div className="cc-land-grid cc-land-grid-3">
            <div>
              <h3 className="cc-land-h3">From what you change</h3>
              <p className="cc-land-p">
                Every edit and every &ldquo;not like that&rdquo; becomes a habit it keeps, whether you said it once for
                this shoot or for good.
              </p>
            </div>
            <div>
              <h3 className="cc-land-h3">You can see all of it</h3>
              <p className="cc-land-p">
                Teach me lists everything it has learned, in plain words. Edit anything, turn it off, or make it forget.
              </p>
            </div>
            <div>
              <h3 className="cc-land-h3">It asks before it guesses</h3>
              <p className="cc-land-p">
                When two of your preferences disagree, it asks which to follow. It never quietly overrides what you said.
              </p>
            </div>
          </div>
        </Section>

        <Section id="pricing" eyebrow="Pricing" title="Start free. Grow into it.">
          <p className="cc-land-p">
            The companion is the same on every plan, with every mode, mood and color. Plans differ in how much you make
            and the pro tools around it.
          </p>
          <Pricing />
        </Section>

        <Section id="privacy" eyebrow="Privacy and control" title="Your work stays yours">
          <ul className="cc-land-checks">
            <li>Only what you export or upload is sent. From Lightroom and Resolve, your RAW files and video never leave your computer.</li>
            <li>Nothing is posted until you approve it, and then you post it yourself.</li>
            <li>What it learns about your voice is yours alone. It is never shared with other photographers.</li>
            <li>The AI provider doesn&apos;t train its models on your work.</li>
            <li>No cookies for visitors and no outside trackers on this site.</li>
          </ul>
          <p className="cc-land-p">
            <Link href="/privacy" className="underline underline-offset-2">
              How your data is handled, in full
            </Link>
          </p>
        </Section>

        <section id="early-access" className="cc-land-final" aria-labelledby="early-access-title">
          <CompanionMark className="h-12 w-12" />
          <h2 id="early-access-title" className="cc-land-h2">
            Spend less time writing about your work
          </h2>
          <p className="cc-land-p">
            Creative Companion is in a small, invite-only trial. Leave your email and you&apos;ll get an invitation as
            places open.
          </p>
          <EarlyAccess />
          <p className="cc-land-small">
            Already invited?{" "}
            <Link href="/sign-in" className="underline underline-offset-2">
              Sign in
            </Link>
          </p>
        </section>
      </main>

      <footer className="cc-land-foot">
        <span>Creative Companion · Right beside you, every shoot.</span>
        <Link href="/privacy">Privacy</Link>
      </footer>
    </div>
  );
}
