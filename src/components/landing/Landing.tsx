/*
 * The public front page (/welcome), for people without an account.
 *
 * Prices and what each plan has come from lib/plans.ts, so change them there and
 * not here. Its look is in app/welcome/landing.css.
 */

import Link from "next/link";
import { Fragment, Suspense, type CSSProperties, type ReactNode } from "react";
import { CompanionMark } from "@/components/icons";
import { PLANS, shownHighlights, type Plan, type PlanId } from "@/lib/plans";
import type { ReadyFeature } from "@/lib/readiness";
import { connection } from "next/server";
import { featuresOn } from "@/lib/readinessServer";
import { Alive } from "./Alive";
import { CountVisit } from "./CountVisit";
import { DrawMark } from "./DrawMark";
import { EarlyAccess } from "./EarlyAccess";
import { LandingCompanion } from "./LandingCompanion";
import { MeetHim } from "./MeetHim";
import { Perch } from "./Perch";

/**
 * The public landing page, for visitors who aren't signed in (src/proxy.ts
 * sends them here from "/"). Server-rendered; only the companion, his
 * buttons, the visit count and the early-access form run in the browser.
 *
 * The live companion (LandingCompanion) is the app's own Lively companion.
 * As you scroll he flies into the empty band (Perch) before each part and
 * adds something the page doesn't say (the lines are in LandingCompanion's
 * STOPS). The bands keep him and his bubble off the page's words.
 *
 * The rest of the page moves too (Alive): parts rise in as you reach them,
 * pictures drift with the scroll and the little demos loop while they're on
 * screen. Mark things with data-reveal / data-live / data-drift (see Alive).
 *
 * Every claim matches the app: Lightroom and Resolve (docs/lightroom-plugin.md,
 * docs/resolve-script.md), privacy (/privacy), plans (lib/plans.ts) and the
 * button names. Change them together.
 */

/** A screenshot from the app, light or dark to match the page. */
function Shot({
  name,
  alt,
  phone = false,
  className = "",
  eager = false,
  drift,
}: {
  name: string;
  alt: string;
  phone?: boolean;
  className?: string;
  eager?: boolean;
  /** How far it drifts against the scroll, in px at the screen's edge (Alive). */
  drift?: number;
}) {
  const kind = phone ? "phone" : "desktop";
  const [w, h] = phone ? [585, 1266] : [1440, 900];
  const loading = eager ? "eager" : "lazy";
  return (
    <span
      className={`cc-lp-shot ${phone ? "cc-lp-shot-phone" : ""} ${className}`}
      data-drift={drift ? "" : undefined}
      style={drift ? ({ "--k": `${drift}px` } as CSSProperties) : undefined}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- small WebP files made for this page (public/landing) */}
      <img src={`/landing/${kind}-${name}-light.webp`} alt={alt} width={w} height={h} loading={loading} decoding="async" className="cc-lp-light" />
      {/* eslint-disable-next-line @next/next/no-img-element -- the same, for the dark page */}
      <img src={`/landing/${kind}-${name}-dark.webp`} alt={alt} width={w} height={h} loading={loading} decoding="async" className="cc-lp-dark" />
    </span>
  );
}

/** The stagger for data-reveal: the nth thing in a row rises a moment after the one before. */
const delay = (n: number) => ({ "--d": n }) as CSSProperties;

/** The hero's heading, word by word, so it rises in as the page opens (landing.css). */
function Rise({ text }: { text: string }) {
  return (
    <>
      {text.split(" ").map((word, i) => (
        <Fragment key={i}>
          {i > 0 && " "}
          <span className="cc-lp-w" style={delay(i)}>
            {word}
          </span>
        </Fragment>
      ))}
    </>
  );
}

function Section({ id, eyebrow, title, children, stop }: { id: string; eyebrow: string; title: ReactNode; children: ReactNode; stop?: string }) {
  return (
    <section id={id} className="cc-lp-section" aria-labelledby={`${id}-title`}>
      {stop && <Perch id={stop} />}
      <p className="cc-lp-eyebrow" data-reveal="">
        {eyebrow}
      </p>
      <h2 id={`${id}-title`} className="cc-lp-h2" data-reveal="" style={delay(1)}>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** One step of "How it works": words on one side, what it looks like on the other. */
function Step({ n, id, title, children, art }: { n: number; id: string; title: string; children: ReactNode; art: ReactNode }) {
  return (
    <li className="cc-lp-step" id={id}>
      <span className="cc-lp-rail-dot" aria-hidden />
      <Perch id={id} />
      <div className="cc-lp-step-words" data-reveal="">
        <p className="cc-lp-num" aria-hidden>
          {String(n).padStart(2, "0")}
        </p>
        <h3 className="cc-lp-h3">
          <span className="sr-only">Step {n}: </span>
          {title}
        </h3>
        {children}
      </div>
      <div className="cc-lp-step-art" data-reveal="" style={delay(2)}>
        {art}
      </div>
    </li>
  );
}

/** Step 1's picture: the three ways a shoot comes in. */
function Sources() {
  const rows: { name: string; how: string }[] = [
    { name: "Lightroom Classic", how: "Start a session with the plugin. Your picks and best-rated photos come over as you edit." },
    { name: "DaVinci Resolve Studio", how: "Run the script and press “Send this timeline”. Your markers become notes." },
    { name: "Your phone or browser", how: "Tap “Add photos or videos”. Straight from the camera roll." },
  ];
  return (
    <div className="cc-lp-card cc-lp-sources" data-live="">
      <p className="cc-lp-mono">New shoot · 3 ways in</p>
      <ul>
        {rows.map((row, i) => (
          <li key={row.name} style={delay(i)}>
            <span className="cc-lp-src-dot" data-i={i} aria-hidden />
            <span>
              <b>{row.name}</b>
              <span>{row.how}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="cc-lp-types" aria-label="File types that work">
        {["JPEG", "HEIC", "DNG", "PNG", "MOV", "MP4"].map((t, i) => (
          <span key={t} style={delay(i)}>
            {t}
          </span>
        ))}
      </p>
    </div>
  );
}

/** Step 4's picture: an approved post with its Post button and the QR code a computer shows. */
function ReadyToPost() {
  // A made-up, decorative grid (not a scannable code): 9 x 9 cells.
  const cells = "111101111100101001101101101100001001000110100101011010110000100111101101101011111".split("");
  return (
    <div className="cc-lp-card cc-lp-ready" aria-hidden data-live="">
      <p className="cc-lp-mono">Instagram carousel · Approved</p>
      <p className="cc-lp-ready-cap">Slow Saturday at Juniper. First latte of the day, a fern on top, and window light doing all the work.</p>
      <div className="cc-lp-ready-row">
        <span className="cc-b cc-b-sm cc-lp-fake cc-lp-approved">Approved</span>
        <span className="cc-b cc-b-sm cc-b-go cc-lp-fake">Post to Instagram</span>
      </div>
      <div className="cc-lp-qr">
        <span className="cc-lp-qr-box">
          <svg viewBox="0 0 9 9" className="cc-lp-qr-code">
            {cells.map((c, i) =>
              c === "1" ? <rect key={i} x={i % 9} y={Math.floor(i / 9)} width="1" height="1" rx="0.18" /> : null,
            )}
          </svg>
          <span className="cc-lp-qr-scan" />
        </span>
        <span>On a computer, scan this with your phone. The share sheet opens with your photos, and the caption is already copied.</span>
      </div>
    </div>
  );
}

/**
 * Where the drafts go, gliding past under the hero. The moving copy is
 * decoration (aria-hidden, shown twice so it loops without a seam); screen
 * readers get the list once. Stops with "Keep still" and less motion.
 */
function Ticker() {
  const places = ["Instagram posts", "Carousels", "Blog posts", "TikTok scripts", "Facebook", "X", "Threads", "LinkedIn", "Bluesky"];
  const row = (
    <span className="cc-lp-ticker-row">
      {places.map((p) => (
        <span key={p}>
          {p}
          <i />
        </span>
      ))}
    </span>
  );
  return (
    <div className="cc-lp-ticker" data-live="">
      <p className="sr-only">Drafts and previews for {places.join(", ")}.</p>
      <p className="cc-lp-ticker-label" aria-hidden>
        Drafts and previews for
      </p>
      <div className="cc-lp-ticker-view" aria-hidden>
        <div className="cc-lp-ticker-track">
          {row}
          {row}
        </div>
      </div>
    </div>
  );
}

const PLAN_ORDER: PlanId[] = ["free", "creator", "studio"];

export function Landing() {
  return (
    <div className="cc-lp" data-landing="">
      <CountVisit />
      <a href="#main" className="cc-lp-skip">
        Skip to the page
      </a>
      <header className="cc-lp-top" data-top-bar="">
        <div className="cc-lp-top-in">
          <a href="#top" className="cc-lp-brand" aria-label="Creative Companion, back to the top">
            <CompanionMark className="h-[30px] w-[30px]" />
            <span>Creative Companion</span>
          </a>
          <nav className="cc-lp-nav" aria-label="On this page">
            <a href="#how">How it works</a>
            <a href="#companion">The companion</a>
            <a href="#plans">Plans</a>
          </nav>
          <div className="cc-lp-top-acts">
            <Link href="/sign-in" className="cc-b cc-b-sm">
              Sign in
            </Link>
            <a href="#early-access" className="cc-b cc-b-sm cc-b-go">
              Get early access
            </a>
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        <section id="top" className="cc-lp-hero" aria-labelledby="hero-title">
          <div className="cc-lp-hero-words">
            <Perch id="hello" tall />
            <p className="cc-lp-eyebrow">For photographers and filmmakers</p>
            <h1 id="hero-title" className="cc-lp-h1">
              <Rise text="Your shoot, ready to post. In your own words." />
            </h1>
            <p className="cc-lp-lede cc-lp-in" style={delay(8)}>
              Export from Lightroom or Resolve, or upload straight from your phone. A little companion writes the posts in
              your voice, shows you exactly how they&apos;ll look, and nothing goes out until you approve it.
            </p>
            <div className="cc-lp-ctas cc-lp-in" style={delay(10)}>
              <a href="#how" className="cc-b">
                See how it works
              </a>
              <a href="#early-access" className="cc-b cc-b-go">
                Get early access
              </a>
            </div>
            <p className="cc-lp-small">
              Already invited?{" "}
              <Link href="/sign-in" className="cc-lp-link">
                Sign in
              </Link>
            </p>
          </div>
          <div className="cc-lp-hero-art cc-lp-in" style={delay(4)} data-live="">
            <span className="cc-lp-deco" aria-hidden>
              <i data-drift="" style={{ "--k": "-70px" } as CSSProperties} />
              <i data-drift="" style={{ "--k": "50px" } as CSSProperties} />
              <i data-drift="" style={{ "--k": "-36px" } as CSSProperties} />
            </span>
            <Shot
              name="01-home"
              alt="Home in Creative Companion: one shoot waiting for approval, with its posts stacked like prints"
              eager
              drift={-18}
            />
            <span className="cc-lp-hero-phone cc-lp-bob">
              <Shot name="01-home" phone alt="" eager drift={-56} />
            </span>
          </div>
        </section>

        <Ticker />

        <Section id="how" eyebrow="How it works" title="From your edit to your feed in four steps">
          <ol className="cc-lp-steps">
            <Step n={1} id="step-in" title="Bring in your shoot" art={<Sources />}>
              <p>
                Finish your edit where you already work. The Lightroom Classic plugin sends your picks and best-rated
                photos, and the DaVinci Resolve Studio script sends the timeline you choose.
              </p>
              <p>
                Not at your desk? Pick photos and videos right from your phone. iPhone and Android files work as they
                are, and your originals keep their full quality.
              </p>
            </Step>
            <Step
              n={2}
              id="step-write"
              title="The companion writes the drafts"
              art={
                <div className="cc-lp-drafting" data-live="">
                  <Shot name="02-shoot" alt="A shoot called Saturday at Juniper Café, with its Instagram carousel drafted" drift={-20} />
                  <span className="cc-lp-chip" aria-hidden>
                    <span className="cc-lp-chip-a">
                      <i />
                      <i />
                      <i />
                      Writing in your voice
                    </span>
                    <span className="cc-lp-chip-b">3 drafts ready</span>
                  </span>
                </div>
              }
            >
              <p>
                Add a quick note about the shoot, typed or said out loud. He writes the Instagram post, a blog post, a
                TikTok script and more, the way you&apos;d write them.
              </p>
              <p>Not generic captions: your words, your habits, the details you gave him.</p>
            </Step>
            <Step
              n={3}
              id="step-check"
              title="See it the way your followers will"
              art={
                <div className="cc-lp-pair" data-live="">
                  <Shot
                    name="04-post-preview-feed"
                    alt="The draft shown as a real Instagram post in the feed, beside its caption and the Approve button"
                    drift={-14}
                  />
                  <span className="cc-lp-pair-phone cc-lp-bob">
                    <Shot
                      name="03-companion-tip"
                      phone
                      alt="On a phone, the companion offering to make a draft punchier, with Shoo, Not now and Make it punchier"
                      drift={-50}
                    />
                  </span>
                </div>
              }
            >
              <p>
                Every draft shows exactly as it&apos;ll look on Instagram, in the feed and on your profile grid. Facebook,
                X, Threads, LinkedIn and Bluesky too.
              </p>
              <p>
                If he spots a typo, a better cover photo or one hashtag too many, he flies over and offers a one-tap
                fix. Or say what&apos;s off and he rewrites it.
              </p>
            </Step>
            <Step n={4} id="step-post" title="Approve it, then post it" art={<ReadyToPost />}>
              <p>
                Nothing posts until you approve it. Then tap &ldquo;Post to Instagram&rdquo; on your phone: the share
                sheet opens with your photos, and the caption is already copied.
              </p>
              <p>On a computer, scan the QR code and finish on your phone.</p>
            </Step>
          </ol>
        </Section>

        <Section id="companion" eyebrow="Meet your companion" title="A little helper that lives in the app" stop="companion">
          <p className="cc-lp-p">
            See the teal square flying around this page? That&apos;s him, the same companion you get in the app. He
            watches your drafts with you, points at what he noticed, and gets out of the way when you&apos;re busy.
          </p>
          <ul className="cc-lp-traits">
            <li data-reveal="" style={delay(0)}>
              <h3 className="cc-lp-h4">Points, then offers a fix</h3>
              <p>He flies right beside a typo or a weak opening and offers to fix it. &ldquo;Not now&rdquo; and &ldquo;Shoo&rdquo; work too.</p>
            </li>
            <li data-reveal="" style={delay(1)}>
              <h3 className="cc-lp-h4">Learns how you write</h3>
              <p>Every edit teaches him. &ldquo;Teach me&rdquo; shows everything he&apos;s picked up, in plain words.</p>
            </li>
            <li data-reveal="" style={delay(2)}>
              <h3 className="cc-lp-h4">Has a life of his own</h3>
              <p>He naps when you&apos;re away, gets curious about your cursor, and on a café shoot he might turn into a coffee cup.</p>
            </li>
            <li data-reveal="" style={delay(3)}>
              <h3 className="cc-lp-h4">Moods change his moves, not his help</h3>
              <p>He has sunny days and grumpy ones. How well and how fast he helps never changes.</p>
            </li>
            <li data-reveal="" style={delay(4)}>
              <h3 className="cc-lp-h4">As lively as you like</h3>
              <p>Lively flies around, Calm stays in the bar, Quiet is just the icon. Switch any time.</p>
            </li>
            <li data-reveal="" style={delay(5)}>
              <h3 className="cc-lp-h4">Yours to name and color</h3>
              <p>Pick his name, his personality and your two colors. Try a few mixes right here.</p>
            </li>
          </ul>
          <MeetHim />
        </Section>

        <Section id="voice" eyebrow="It learns you" title="Sounds like you, and gets closer every shoot" stop="voice">
          <div className="cc-lp-split">
            <ul className="cc-lp-list">
              <li>
                <b>From what you change.</b> Every edit and every &ldquo;not like that&rdquo; becomes a habit he keeps, for
                this shoot or for good.
              </li>
              <li>
                <b>You can see all of it.</b> &ldquo;Teach me&rdquo; lists what he&apos;s learned. Edit anything, turn it off,
                or make him forget.
              </li>
              <li>
                <b>He asks before he guesses.</b> When two of your habits disagree, he asks which one to follow.
              </li>
              <li>
                <b>Writing for clients too?</b> He keeps a separate voice for each client, so your posts still sound
                like you.
              </li>
            </ul>
            <Shot name="06-teach-me" alt="The Teach me page, listing the habits the companion learned from your edits" />
          </div>
        </Section>

        <Section id="control" eyebrow="You're in charge" title="Your work stays yours" stop="control">
          <ul className="cc-lp-checks">
            <li data-reveal="" style={delay(0)}>Nothing posts until you approve it.</li>
            <li data-reveal="" style={delay(1)}>He changes the words, never the facts you gave him.</li>
            <li data-reveal="" style={delay(2)}>Only what you export or upload is sent. From Lightroom, RAW files never leave your computer.</li>
            <li data-reveal="" style={delay(3)}>What he learns about your voice is yours alone. It&apos;s never shared with anyone else.</li>
            <li data-reveal="" style={delay(4)}>The AI provider doesn&apos;t train its models on your work.</li>
            <li data-reveal="" style={delay(5)}>No cookies for visitors and no outside trackers on this page.</li>
          </ul>
          <p className="cc-lp-p">
            <Link href="/privacy" className="cc-lp-link">
              How your data is handled, in full
            </Link>
          </p>
        </Section>

        <Section id="plans" eyebrow="Plans" title="Start free. Grow into it." stop="plans">
          <p className="cc-lp-p">The whole companion comes with every plan. Plans differ in how much you make and the pro tools around it.</p>
          <ul className="cc-lp-plans">
            {PLAN_ORDER.map((id) => {
              const plan = PLANS[id];
              return (
                <li
                  key={id}
                  className="cc-lp-card cc-lp-plan"
                  data-mid={id === "creator" ? "" : undefined}
                  data-reveal=""
                  style={delay(PLAN_ORDER.indexOf(id))}
                >
                  <h3 className="cc-lp-h4">{plan.name}</h3>
                  <p className="cc-lp-plan-tag">{plan.tagline}</p>
                  <p className="cc-lp-price">
                    {plan.price.month === 0 ? (
                      "$0"
                    ) : (
                      <>
                        ${plan.price.month}
                        <span> a month, or ${plan.price.year} a year</span>
                      </>
                    )}
                  </p>
                  <ul>
                    <Suspense fallback={<PlanLines plan={plan} on={NONE} />}>
                      <ReadyPlanLines plan={plan} />
                    </Suspense>
                  </ul>
                </li>
              );
            })}
          </ul>
        </Section>

        <section id="early-access" className="cc-lp-final" aria-labelledby="early-access-title">
          <Perch id="early" tall />
          <DrawMark className="h-14 w-14" />
          <h2 id="early-access-title" className="cc-lp-h2">
            Be one of the first in
          </h2>
          <p className="cc-lp-p">
            Creative Companion is in a small, invite-only trial.
          </p>
          <Suspense fallback={null}>
            <ReadyEarlyAccess />
          </Suspense>
          <p className="cc-lp-small">
            Already invited?{" "}
            <Link href="/sign-in" className="cc-lp-link">
              Sign in
            </Link>
          </p>
        </section>
      </main>

      <footer className="cc-lp-foot">
        <span>Creative Companion · Right beside you, every shoot.</span>
        <span className="cc-lp-foot-links">
          <Link href="/privacy">Privacy</Link>
          <Link href="/sign-in">Sign in</Link>
        </span>
      </footer>

      <LandingCompanion />
      <Alive />
    </div>
  );
}

/*
 * The page itself is made once, ahead of time. The few parts that depend on
 * a feature being set up (lib/readiness.ts) are asked for when someone
 * visits, and stream in with the page: a plan's lines about review links,
 * and the early-access box.
 */
const NONE: ReadonlySet<ReadyFeature> = new Set();

function PlanLines({ plan, on }: { plan: Plan; on: ReadonlySet<ReadyFeature> }) {
  return shownHighlights(plan, on).map((line) => <li key={line}>{line}</li>);
}

async function ReadyPlanLines({ plan }: { plan: Plan }) {
  // At the visit, never while the page is built: the answer depends on the live setup.
  await connection();
  return <PlanLines plan={plan} on={new Set(await featuresOn())} />;
}

/** The early-access box, only while the list can take emails. */
async function ReadyEarlyAccess() {
  await connection();
  if (!(await featuresOn()).includes("earlyAccessList")) return null;
  return (
    <>
      <p className="cc-lp-p cc-appear">Leave your email and you&apos;ll get an invitation as places open.</p>
      <EarlyAccess />
    </>
  );
}
