import Link from "next/link";
import type { ReactNode } from "react";

/**
 * How the hosted version handles data. Every statement about a provider
 * was checked against that provider's own documentation on 2026-11-24 (see
 * docs/release-progress.md); re-check before changing providers or plans.
 */

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-lg font-semibold text-stone-900">{title}</h2>
      <div className="mt-2 space-y-2 text-sm leading-6 text-stone-700">{children}</div>
    </section>
  );
}

export default function Privacy() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-6 sm:py-10">
      <div className="glass rounded-3xl p-5 sm:p-8">
      <Link href="/" className="text-sm text-stone-500 underline">
        Back to your projects
      </Link>
      <h1 className="mt-4 text-3xl font-semibold tracking-tight text-stone-900">How your data is handled</h1>
      <p className="mt-2 text-sm text-stone-600">
        Creative Companion is in a small, invite-only trial. This page explains what happens to the weddings you add.
        Updated 25 November 2026.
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
          Photos are resized in your browser before upload, which also removes location data from them. Audio from
          voice notes is never stored; only the transcript you approve is.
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
      </Section>

      <Section title="Running the app">
        <p>
          The app runs on Vercel. When something goes wrong, the server records which page failed and the kind of
          error, never what you wrote or uploaded. To apply fair-use limits, the app keeps a record of each AI request:
          its type, time and size, not its content.
        </p>
        <p>Your email address is used only to send you sign-in links.</p>
      </Section>

      <Section title="Deleting your work">
        <p>
          Deleting a wedding removes its details, notes, drafts and photos from the app straight away, along with
          anything the companion learned from it. To have your whole account deleted, ask the person who invited you
          to the trial. Supabase may keep copies in its backups for a limited time after deletion.
        </p>
      </Section>

      <Section title="Your clients">
        <p>
          The weddings you add are about real people. Before adding client photos and details, make sure your contract
          with them allows sharing them with service providers such as these.
        </p>
      </Section>
      </div>
    </main>
  );
}
