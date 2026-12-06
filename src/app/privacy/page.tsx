import Link from "next/link";
import type { ReactNode } from "react";
import { PageMotion } from "@/components/PageMotion";

/**
 * How the hosted version handles data. Every statement about a provider
 * was checked against that provider's own documentation on 2026-11-24 (see
 * docs/release-progress.md); re-check before changing providers or plans.
 */

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="font-display text-[19px] font-bold leading-tight tracking-[-0.02em] text-[var(--ink)]">{title}</h2>
      <div className="mt-2 space-y-2 text-[15px] leading-relaxed text-[var(--ink)]">{children}</div>
    </section>
  );
}

/** The privacy page, linked from sign-in and the account menu. */
export default function Privacy() {
  return (
    <PageMotion>
    <main className="cc-main">
      <div className="mx-auto max-w-2xl">
      <Link href="/" transitionTypes={["nav-back"]} className="cc-back">
        ← Home
      </Link>
      <h1 className="cc-h">How your data is handled</h1>
      <p className="cc-sub">
        Creative Companion is in a small, invite-only trial. This page explains what happens to the shoots you add.
        Updated 6 December 2026.
      </p>

      <Section title="What is stored, and who can see it">
        <p>
          Your projects (names, confirmed details, notes, approved transcripts and drafts), the photos you upload, your
          brand voice and what the companion learns from your feedback are stored in your account. They are kept by
          Supabase, the database and file-storage service the app runs on.
        </p>
        <p>
          Only you can open them when signed in: the database itself refuses one account&apos;s requests for another
          account&apos;s data. The people running the trial can reach the database to maintain it and do not look at
          your work otherwise.
        </p>
        <p>
          The one exception is a post kit, which you make yourself with <b>Post from your phone</b>. Its QR code holds a
          private link to one shoot&apos;s social post: its caption, its chosen photos and the shoot&apos;s name.
          The link opens without signing in, so anyone you give it to can see that kit, and it stops working after 48
          hours. Nothing else in your account is reachable through it.
        </p>
        <p>
          Each photo you upload is kept twice. The original is stored exactly as it came from your camera or phone,
          at full quality and with everything the file carries, including location data if your camera recorded
          it, so you can always get it back. A smaller copy is made in your browser, without location data, and
          that copy is the only one the app shows or sends anywhere. Audio from voice notes is never stored; only
          the transcript you approve is.
        </p>
        <p>
          Your settings (the companion&apos;s mode, your colors, your name and photo, your website and a capture of
          it, if you add one) are kept in your account too, so they follow you to any browser you sign in on.
        </p>
      </Section>

      <Section title="Writing drafts: Anthropic">
        <p>
          When you generate or revise a draft, the project&apos;s photos, confirmed details, notes and brand voice are
          sent to Anthropic&apos;s Claude API. Anthropic&apos;s documentation says that, for the model this app uses,
          prompts and responses are not retained by default and are not used to train its models without permission.
          Anthropic may keep content that its automated safety systems flag for up to two years, or where the law
          requires it.
        </p>
      </Section>

      <Section title="Voice notes and spoken commands: ElevenLabs">
        <p>
          When you transcribe a voice note or speak a command (such as &ldquo;yes to the writing, no to the
          photos&rdquo;), the recording is sent to ElevenLabs. The microphone is only on after you tap it, and a red
          dot shows while it listens. Straight after, the app asks
          ElevenLabs to delete the transcript, which ElevenLabs says removes the audio and text from its database. Its
          backups can keep copies for up to 30 days, and its debugging and moderation logs may keep data about the
          request for a period it does not state. This is not zero retention. The app&apos;s ElevenLabs account is set
          so recordings are not used to train its models. You can always type notes instead.
        </p>
        <p>
          When the companion answers out loud (Talk back, the speaker button in the voice bar), only its short reply,
          such as &ldquo;Your reel script is ready&rdquo;, is sent to ElevenLabs to be turned into speech: never your
          notes, drafts or photos. Where that isn&apos;t set up, your browser&apos;s own voice reads the reply and
          nothing is sent. Turn Talk back off with the speaker button.
        </p>
      </Section>

      <Section title="The Lightroom Classic plugin">
        <p>
          If you add the Creative Companion plugin to Lightroom Classic, it records nothing until you choose Start
          session, and stops when you choose Stop session. While a session runs, it sends the companion what you do
          with each photo you look at: its star rating, pick or reject flag, colour label, keywords, caption and title,
          a few words about the edit (such as &ldquo;brighter, cropped&rdquo;) and how long you spent on it. It also
          sends small JPEG copies of picks and 4- or 5-star photos, up to 12 per shoot, made by Lightroom&apos;s own
          export with location and face data removed. RAW files and full-size originals are never sent.
        </p>
        <p>
          All of this is stored with the shoot in your account and deleted with it. Ratings and picks only tell the
          companion which photos you valued; your captions, titles and keywords are used like your own notes. Edit
          details and time spent are not sent to Anthropic.
        </p>
        <p>
          The plugin signs in with the same emailed code as the website and keeps that login in Lightroom&apos;s
          password store. Sign out from the plugin&apos;s menu to end it.
        </p>
      </Section>

      <Section title="The DaVinci Resolve script">
        <p>
          If you add the Creative Companion script to DaVinci Resolve Studio, it sends nothing until you press Send
          this timeline. Then it sends the clips on the timeline in order, with their length, your marker names and
          notes, flags, clip colours and keywords, and up to 12 still frames taken at your markers or from the middle of
          the longest clips, made small before sending. The video itself is never sent. Sending again updates the same
          shoot.
        </p>
        <p>
          It signs in with the same emailed code as the website and keeps that login in the Mac&apos;s keychain. Your
          marker notes are used like your own notes when writing drafts.
        </p>
      </Section>

      <Section title="Running the app">
        <p>
          The app runs on Vercel. When something goes wrong, the server records which page failed and the kind of
          error, never what you wrote or uploaded. To apply fair-use limits, the app keeps a record of each AI request:
          its type, time and size, not its content.
        </p>
        <p>
          To see whether the app is helping, it counts a few moments with your account: that you used it on a day,
          opening and finishing the quick start (with your 1 to 5 rating and how long the first sample took), and
          which version of a draft you approved. Never what you wrote, your photos or your email address. The page
          that shows them has totals only, and the counts are deleted with your account. Nothing is counted when your
          browser sends Do Not Track or Global Privacy Control.
        </p>
        <p>Your email address is used only to send you sign-in links.</p>
      </Section>

      <Section title="The website and its demo">
        <p>
          The demo on the home page needs no account. What you paste into it is sent once to Anthropic&apos;s Claude
          API to write the example caption, under the same terms as above, and is then dropped: the app does not store
          or log it. To keep the demo from being overused, the server counts tries with a code made from your
          connection and the date. The code changes every day, cannot be turned back into your IP address, and is
          deleted after two days. The same daily code is used to count how many different people saw the page, tried
          the demo and asked for early access each day; only those daily totals are kept. The site sets no cookies
          for visitors, uses no outside trackers, and counts nothing when your browser sends Do Not Track or Global
          Privacy Control.
        </p>
        <p>
          If you ask for early access, your email address is kept on the early-access list so you can be invited, and
          for nothing else. To be taken off it, reply to your invitation, or ask the person running the trial.
        </p>
      </Section>

      <Section title="Deleting your work">
        <p>
          Deleting a shoot removes its details, notes, drafts, photos and post kit from the app straight away, along
          with anything the companion learned from it. A kit link made before then may still show its photos from a
          cache for a while, never beyond its 48 hours. To have your whole account deleted, ask the person who invited you
          to the trial. Supabase may keep copies in its backups for a limited time after deletion.
        </p>
      </Section>

      <Section title="Your clients">
        <p>
          The shoots you add are about real people. Before adding client photos and details, make sure your contract
          with them allows sharing them with service providers such as these.
        </p>
      </Section>
      </div>
    </main>
    </PageMotion>
  );
}
