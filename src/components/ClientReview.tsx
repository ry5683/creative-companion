"use client";

import { useEffect, useRef, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { FRAME_CSS } from "@/lib/postFrame";
import {
  MAX_COMMENT,
  MAX_NAME,
  REVIEW_POST_NAMES,
  type OpenedReview,
  type ReviewAnswer,
  type ReviewPost,
  type ReviewVerdict,
} from "@/lib/review";
import { BlogFlow } from "./DraftPreviews";
import { BlogIcon, CheckIcon, ReelIcon, SocialIcon } from "./icons";
import { Button, inputClass } from "./ui";

/**
 * The client's side of a review link (/approve): who shared it, each post
 * as it will go out, and on each one Approve or Ask for changes. The
 * client needs no account. Their name is optional and remembered on this
 * device, so they type it once. A post they already answered shows that
 * answer, and they can change their mind while the link works.
 */

/** Where this device remembers the client's name. */
const NAME_KEY = "cc-review-name";

const POST_ICONS = { post: SocialIcon, blog: BlogIcon, tiktok: ReelIcon } as const;

export function ClientReview({
  token,
  initial,
  unavailable = false,
}: {
  token: string | null;
  initial: OpenedReview | null;
  /** The server couldn't check the link just now. It may well still work, so this isn't called "ended". */
  unavailable?: boolean;
}) {
  const [review, setReview] = useState(initial);
  const nameInput = useRef<HTMLInputElement>(null);

  // Fills in the name this device remembers. The field is the only place the name is kept until an answer is sent.
  useEffect(() => {
    try {
      if (nameInput.current && !nameInput.current.value) nameInput.current.value = localStorage.getItem(NAME_KEY) ?? "";
    } catch {
      // Private browsing: they type it each time.
    }
  }, []);

  if (token && !review && unavailable) {
    return (
      <div className="cc-card cc-rise" role="alert">
        <h1 className="cc-h !m-0">These posts can&apos;t open right now</h1>
        <p className="text-sm text-stone-600">
          Your link is probably fine. Something on our side is having trouble, so please try again in a little while.
        </p>
        <div className="flex justify-end">
          <Button variant="primary" onClick={() => window.location.reload()}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  if (!token || !review) {
    return (
      <div className="cc-card cc-rise">
        <h1 className="cc-h !m-0">This review link has ended</h1>
        <p className="text-sm text-stone-600">
          Review links work for two weeks, and a new one replaces the old. Ask the photographer who sent it for a fresh link.
        </p>
      </div>
    );
  }

  const { snapshot } = review;
  const answered = (id: ReviewPost["id"]) => review.answers.find((a) => a.post === id) ?? null;
  const done = snapshot.posts.filter((p) => answered(p.id)).length;
  const until = new Date(review.expiresAt).toLocaleDateString(undefined, { month: "long", day: "numeric" });

  const rememberName = (value: string) => {
    try {
      localStorage.setItem(NAME_KEY, value.slice(0, MAX_NAME));
    } catch {
      // Not remembered; nothing else changes.
    }
  };

  const send = async (post: ReviewPost["id"], verdict: ReviewVerdict, comment: string) => {
    const next = await api<OpenedReview>(
      "/api/review",
      jsonRequest("POST", { token, post, verdict, comment, name: nameInput.current?.value ?? "" }),
    );
    setReview(next);
  };

  return (
    <div className="cc-rise grid gap-4">
      <header className="grid gap-1">
        <p className="cc-mono">For your review</p>
        <h1 className="cc-h !m-0">{snapshot.shoot}</h1>
        <p className="cc-sub !m-0">
          {snapshot.from} shared {snapshot.posts.length === 1 ? "this post" : `these ${snapshot.posts.length} posts`} with you. Approve
          each one, or say what you&apos;d like changed.
        </p>
      </header>

      <label className="grid max-w-xs gap-1 text-sm text-stone-700">
        Your name <span className="text-xs text-stone-500">(optional, so they know who answered)</span>
        <input
          ref={nameInput}
          className={inputClass}
          maxLength={MAX_NAME}
          autoComplete="name"
          onChange={(event) => rememberName(event.target.value)}
        />
      </label>

      {snapshot.posts.map((post) => (
        <PostCard key={post.id} post={post} answer={answered(post.id)} onAnswer={(verdict, comment) => send(post.id, verdict, comment)} />
      ))}

      <p className="cc-mono text-center" aria-live="polite">
        {done === snapshot.posts.length ? "All answered. Thank you!" : `${done} of ${snapshot.posts.length} answered`} · This link works until {until}.
      </p>
    </div>
  );
}

/** One post, as it will go out, with the client's answer below it. */
function PostCard({
  post,
  answer,
  onAnswer,
}: {
  post: ReviewPost;
  answer: ReviewAnswer | null;
  onAnswer: (verdict: ReviewVerdict, comment: string) => Promise<void>;
}) {
  const Icon = POST_ICONS[post.id];
  return (
    <section className="cc-card" aria-label={REVIEW_POST_NAMES[post.id]}>
      <h2>
        <Icon className="h-4 w-4" /> {REVIEW_POST_NAMES[post.id]}
      </h2>
      {post.id === "post" && <SocialPreview post={post} />}
      {post.id === "blog" && <BlogPreview post={post} />}
      {post.id === "tiktok" && <TikTokPreview post={post} />}
      <AnswerBar answer={answer} onAnswer={onAnswer} />
    </section>
  );
}

function SocialPreview({ post }: { post: Extract<ReviewPost, { id: "post" }> }) {
  return (
    <div className="grid gap-3">
      {post.photos.length > 0 && (
        <div className="-mx-1 flex snap-x snap-mandatory gap-2 overflow-x-auto px-1 pb-1" tabIndex={0} aria-label="Photos, in posting order">
          {post.photos.map((src, index) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={src}
              src={src}
              alt={`Photo ${index + 1} of ${post.photos.length}`}
              loading="lazy"
              className="w-[62%] shrink-0 snap-start rounded-lg object-cover sm:w-56"
              style={{ aspectRatio: FRAME_CSS[post.frame] }}
            />
          ))}
        </div>
      )}
      {post.caption.trim() && <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-stone-800">{post.caption}</p>}
    </div>
  );
}

function BlogPreview({ post }: { post: Extract<ReviewPost, { id: "blog" }> }) {
  // Photos are kept short here: the client is checking the words and the picks, not the full-size photos.
  return (
    <article className="grid gap-3 text-[15px] leading-relaxed text-stone-800 [&_img]:max-h-72">
      <h3 className="font-display text-xl font-bold tracking-[-0.02em] text-[var(--ink)]">{post.title}</h3>
      <BlogFlow body={post.body} photos={post.photos.map((src, i) => ({ src, alt: `Photo ${i + 1}` }))} />
    </article>
  );
}

function TikTokPreview({ post }: { post: Extract<ReviewPost, { id: "tiktok" }> }) {
  const seconds = post.beats.reduce((sum, b) => sum + b.seconds, 0);
  return (
    <div className="grid gap-3 text-[15px] text-stone-800">
      {post.hook && (
        <p>
          <span className="cc-mono">Opens with</span> <b>{post.hook}</b>
        </p>
      )}
      <ol className="grid gap-2">
        {post.beats.map((beat, index) => (
          <li key={index} className="flex gap-3">
            {beat.photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={beat.photo} alt="" loading="lazy" className="aspect-[9/16] w-12 shrink-0 self-start rounded-md object-cover" />
            ) : (
              <span className="aspect-[9/16] w-12 shrink-0 rounded-md bg-stone-100" aria-hidden />
            )}
            <span className="min-w-0">
              <span className="cc-mono block">
                Shot {index + 1} · {beat.seconds}s
              </span>
              {beat.text && <span className="block font-medium">{beat.text}</span>}
              {beat.voiceover && <span className="block text-stone-600">“{beat.voiceover}”</span>}
            </span>
          </li>
        ))}
      </ol>
      {seconds > 0 && <p className="cc-mono">About {Math.round(seconds)} seconds</p>}
      {post.caption.trim() && <p className="whitespace-pre-wrap">{post.caption}</p>}
    </div>
  );
}

/** Approve, or say what to change. Once answered, shows the answer with a way to change it. */
function AnswerBar({ answer, onAnswer }: { answer: ReviewAnswer | null; onAnswer: (verdict: ReviewVerdict, comment: string) => Promise<void> }) {
  const [writing, setWriting] = useState(false);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);

  const run = async (verdict: ReviewVerdict) => {
    setBusy(true);
    setError(null);
    try {
      await onAnswer(verdict, verdict === "changes" ? comment : "");
      setWriting(false);
      setChanging(false);
      setComment("");
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (answer && !changing) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--line)] pt-3 text-sm" role="status">
        {answer.verdict === "approve" ? (
          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
            <CheckIcon className="h-4 w-4" /> Approved
          </span>
        ) : (
          <span className="min-w-0 text-stone-700">
            <b>You asked for changes:</b> “{answer.comment}”
          </span>
        )}
        <button type="button" className="text-stone-600 underline underline-offset-2" onClick={() => setChanging(true)}>
          Change my answer
        </button>
      </div>
    );
  }

  return (
    <div className="grid gap-2 border-t border-[var(--line)] pt-3">
      {writing ? (
        <>
          <label className="grid gap-1 text-sm text-stone-700">
            What would you like changed?
            <textarea
              className={`${inputClass} min-h-20`}
              value={comment}
              maxLength={MAX_COMMENT}
              autoFocus
              placeholder="e.g. Use the photo of the cake first, and mention the venue."
              onChange={(event) => setComment(event.target.value)}
            />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="quiet" disabled={busy} onClick={() => setWriting(false)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={busy || !comment.trim()} onClick={() => void run("changes")}>
              {busy ? "Sending…" : "Send my note"}
            </Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap justify-end gap-2">
          {answer && (
            <Button variant="quiet" disabled={busy} onClick={() => setChanging(false)}>
              Keep my answer
            </Button>
          )}
          <Button disabled={busy} onClick={() => setWriting(true)}>
            Ask for changes
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void run("approve")}>
            <CheckIcon className="h-4 w-4" /> {busy ? "Sending…" : "Approve"}
          </Button>
        </div>
      )}
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
