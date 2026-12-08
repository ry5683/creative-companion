"use client";

import { useEffect, useRef, useState } from "react";
import { reduceMotion } from "@/lib/access";
import { api, jsonRequest } from "@/lib/client";
import { companionReact, companionSay } from "@/lib/companion/store";
import { forget, warmUp, warmed } from "@/lib/warmUp";
import { MIN_TALK_ANSWERS, MIN_TALK_CHARS, TALK_QUESTIONS } from "@/lib/talkQuestions";
import type { TalkNotes } from "@/lib/types";
import { Button, GrowingTextarea, inputClass } from "./ui";
import { VoiceNote } from "./VoiceNote";

/**
 * Talk to me: a few questions, answered out loud (or typed), so the
 * companion hears how you naturally talk and writes your posts that way.
 *
 * Some questions are about a shoot and some are about everyday life
 * (lib/talkQuestions). Each answer is kept as a sample of how you sound,
 * then one AI call turns them into short notes (lib/talkVoice) that you can
 * read and change here, in /setup, or later in Teach me. Only the words are
 * kept: the recording is sent for transcription and dropped.
 *
 * Phases: "start" (Teach me only: a button to begin), "ask" (one question
 * at a time), "learning" (the AI is reading), "notes" (what it heard).
 * Each phase and each question fades up as it arrives (cc-rise, still with
 * Less motion).
 */

type Phase = "start" | "ask" | "learning" | "notes";

/** What Talk to me asks the server for before it can show anything. */
type Start = { talk: TalkNotes | null; provider: string | null };

const voiceUrlFor = (creatorId: string) => `/api/creators/${encodeURIComponent(creatorId)}/voice`;

/**
 * Loads what Talk to me needs ahead of time (lib/warmUp), so a page that is
 * about to show it (the setup's last step) can have it arrive complete.
 */
export function warmUpTalkToMe(creatorId = "studio"): Promise<Start> {
  return warmUp(`talk:${creatorId}`, () =>
    Promise.all([
      api<{ talk: TalkNotes | null }>(voiceUrlFor(creatorId)).catch(() => ({ talk: null })),
      api<{ transcription: string }>("/api/status").catch(() => null),
    ]).then(([v, s]) => ({ talk: v.talk, provider: s?.transcription ?? null })),
  );
}

export function TalkToMe({
  creatorId = "studio",
  where,
  onAnswered,
}: {
  creatorId?: string;
  where: "setup" | "teach";
  /** After each answer is kept, so a page listing them can refresh. */
  onAnswered?: () => void;
}) {
  const voiceUrl = voiceUrlFor(creatorId);
  // Loaded ahead of time? Then it shows complete right away.
  const [ready] = useState(() => warmed<Start>(`talk:${creatorId}`));
  const [loaded, setLoaded] = useState(!!ready);
  const [phase, setPhase] = useState<Phase>(ready?.talk ? "notes" : where === "teach" ? "start" : "ask");
  const [provider, setProvider] = useState<string | null>(ready?.provider ?? null);
  const [talk, setTalk] = useState<TalkNotes | null>(ready?.talk ?? null);
  const [at, setAt] = useState(0);
  /** Questions answered (by id) since this opened. */
  const [answered, setAnswered] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [how, setHow] = useState<"said" | "typed">("typed");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState(ready?.talk?.notes ?? "");
  const [saved, setSaved] = useState<"" | "saving" | "saved">("");
  const question = useRef<HTMLParagraphElement>(null);
  const moved = useRef(false);

  // Once shown, answers here change what was learned, so the next showing asks again.
  useEffect(() => () => forget(`talk:${creatorId}`), [creatorId]);

  // What's already been learned, and which transcriber is set up (unless loaded ahead).
  useEffect(() => {
    if (ready) return;
    let live = true;
    api<{ talk: TalkNotes | null }>(voiceUrl)
      .then((v) => {
        if (!live) return;
        setTalk(v.talk);
        if (v.talk) {
          setDraft(v.talk.notes);
          setPhase("notes");
        }
      })
      .catch(() => undefined)
      .finally(() => live && setLoaded(true));
    api<{ transcription: string }>("/api/status")
      .then((s) => live && setProvider(s.transcription))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [voiceUrl, ready]);

  // A new question takes focus (not the first), so a screen reader reads it out.
  useEffect(() => {
    if (phase !== "ask") return;
    if (!moved.current) {
      moved.current = true;
      return;
    }
    question.current?.focus({ preventScroll: true });
    question.current?.scrollIntoView({ block: "nearest", behavior: reduceMotion() ? "auto" : "smooth" });
  }, [at, phase]);

  const q = TALK_QUESTIONS[at];
  const enough = answered.length >= MIN_TALK_ANSWERS;
  const last = at >= TALK_QUESTIONS.length - 1;

  /** The next question not yet answered, after `from`, or -1 when none is left. */
  const nextOpen = (from: number, done: string[]) => {
    for (let i = from + 1; i < TALK_QUESTIONS.length; i++) if (!done.includes(TALK_QUESTIONS[i].id)) return i;
    return -1;
  };

  const moveOn = (done: string[]) => {
    setText("");
    setHow("typed");
    setError(null);
    const n = nextOpen(at, done);
    if (n >= 0) setAt(n);
    else if (done.length >= MIN_TALK_ANSWERS) void learn();
    else {
      // Skipped too many: go round again from the first one not answered.
      const again = nextOpen(-1, done);
      setAt(again >= 0 ? again : 0);
      setError(`I need at least ${MIN_TALK_ANSWERS} answers to hear how you talk. Pick any of these.`);
    }
  };

  async function keep() {
    setBusy(true);
    setError(null);
    try {
      await api(voiceUrl, jsonRequest("POST", { text, how, question: q.text }));
      const done = [...answered, q.id];
      setAnswered(done);
      onAnswered?.();
      companionReact("nod");
      moveOn(done);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function learn() {
    setPhase("learning");
    setError(null);
    try {
      const r = await api<{ talk: TalkNotes }>(`${voiceUrl}/talk`, { method: "POST" });
      setTalk(r.talk);
      setDraft(r.talk.notes);
      setSaved("");
      setPhase("notes");
      companionReact("joy");
      companionSay("I've got a feel for how you talk. Have a look.", 2600);
    } catch (cause) {
      setError((cause as Error).message);
      setPhase("ask");
    }
  }

  async function saveNotes() {
    setSaved("saving");
    setError(null);
    try {
      const r = await api<{ talk: TalkNotes | null }>(`${voiceUrl}/talk`, jsonRequest("PATCH", { notes: draft }));
      setTalk(r.talk);
      setDraft(r.talk?.notes ?? "");
      setSaved("saved");
      companionReact("nod");
      if (!r.talk) setPhase(where === "teach" ? "start" : "ask");
    } catch (cause) {
      setError((cause as Error).message);
      setSaved("");
    }
  }

  const askMore = () => {
    const n = nextOpen(-1, answered);
    setAt(n >= 0 ? n : 0);
    setAnswered(n >= 0 ? answered : []);
    setText("");
    setHow("typed");
    setError(null);
    setPhase("ask");
  };

  if (!loaded) return <p className="cc-hint m-0 py-2">Loading…</p>;

  const alert = error && (
    <p role="alert" className="cc-rise mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
      {error}
    </p>
  );

  if (phase === "start") {
    return (
      <div key="start" className="cc-rise grid gap-3">
        <p className="m-0 text-base leading-relaxed text-[var(--ink)]">
          Answer a few questions out loud, some about your work and some about anything else. I&apos;ll learn how you naturally talk and write
          your posts that way. You can type instead.
        </p>
        <div>
          <Button variant="primary" onClick={askMore}>
            Answer a few questions
          </Button>
        </div>
      </div>
    );
  }

  if (phase === "learning") {
    return (
      <div key="learning" className="cc-rise py-3" role="status">
        <p className="m-0 text-base text-[var(--ink)]">Listening back to what you said…</p>
        <p className="cc-hint m-0 mt-1">This takes a few seconds.</p>
      </div>
    );
  }

  if (phase === "notes" && talk) {
    const dirty = draft.trim() !== talk.notes.trim();
    return (
      <div key="notes" className="cc-rise grid gap-3">
        <div>
          <h3 className="m-0 fs-15 font-semibold text-[var(--ink)]">What I heard</h3>
          <p className="cc-hint m-0 mt-1">
            How you talk, and how I&apos;ll carry it into your captions and posts. One note per line. Change anything that isn&apos;t you, or
            clear it all to start over.
          </p>
        </div>
        <GrowingTextarea
          className={`${inputClass} min-h-28 leading-relaxed`}
          aria-label="How you talk"
          value={draft}
          maxLength={1500}
          onChange={(e) => {
            setDraft(e.target.value);
            setSaved("");
          }}
        />
        {alert}
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={askMore}>Answer more questions</Button>
          {dirty && (
            <Button className="cc-rise" variant="primary" disabled={saved === "saving"} onClick={() => void saveNotes()}>
              {saved === "saving" ? "Saving…" : "Save changes"}
            </Button>
          )}
          <span aria-live="polite" className="cc-mono">
            {saved === "saved" && !dirty ? "Saved" : ""}
          </span>
        </div>
        {where === "setup" && <p className="cc-hint m-0">You can change these any time in Teach me.</p>}
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      <ol aria-hidden className="m-0 flex list-none gap-1.5 p-0">
        {TALK_QUESTIONS.map((t, i) => (
          <li
            key={t.id}
            className={`h-1 flex-1 rounded-full transition-colors duration-300 ${
              answered.includes(t.id) ? "bg-[var(--comp-strong)]" : i === at ? "bg-[var(--ink-muted)]" : "bg-[var(--line)]"
            }`}
          />
        ))}
      </ol>
      <div key={q.id} className="cc-rise">
        <p className="cc-mono m-0">
          Question {at + 1} of {TALK_QUESTIONS.length} · {q.about === "shoot" ? "About your work" : "About anything"}
        </p>
        <p ref={question} tabIndex={-1} className="m-0 mt-1 fs-19 font-semibold leading-snug text-[var(--ink)] focus:outline-none">
          {q.text}
        </p>
        <p className="cc-hint m-0 mt-1">{q.nudge}</p>
        <VoiceNote
          provider={provider}
          disabled={busy}
          cues={[]}
          title="Say it out loud"
          button="Start talking"
          saveLabel="Use these words"
          intro="Answer the way you'd tell a friend, ums and all."
          onSave={async (words) => {
            setText((t) => (t.trim() ? `${t.trim()} ${words}` : words));
            setHow("said");
          }}
        />
        <label className="mt-3 block">
          <span className="text-sm font-medium text-[var(--ink)]">{how === "said" ? "What I heard (fix anything I got wrong)" : "Or type it"}</span>
          <GrowingTextarea
            className={`${inputClass} mt-1.5 min-h-24`}
            value={text}
            maxLength={2000}
            placeholder="Type your answer here."
            onChange={(e) => setText(e.target.value)}
          />
        </label>
      </div>
      {alert}
      <div className="flex flex-wrap items-center gap-2">
        {enough && (
          <Button className="cc-rise mr-auto" onClick={() => void learn()}>
            That&apos;s enough, show me what you heard
          </Button>
        )}
        {talk && (
          <Button variant="quiet" disabled={busy} onClick={() => setPhase("notes")}>
            Back to what I heard
          </Button>
        )}
        <Button variant="quiet" disabled={busy} onClick={() => moveOn(answered)}>
          {last && enough ? "Skip and finish" : "Skip this one"}
        </Button>
        <Button variant="primary" disabled={busy || text.trim().length < MIN_TALK_CHARS} onClick={() => void keep()}>
          {busy ? "Keeping…" : last ? "Keep it and finish" : "Keep it, next question"}
        </Button>
      </div>
      {text.trim().length > 0 && text.trim().length < MIN_TALK_CHARS && (
        <p className="cc-hint cc-rise m-0">A sentence or two helps me hear you.</p>
      )}
    </div>
  );
}
