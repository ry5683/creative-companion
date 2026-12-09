"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, copyText, jsonRequest } from "@/lib/client";
import { askUpgrade, usePlan } from "@/lib/planClient";
import { PLANS } from "@/lib/plans";
import { answerLine, type ReviewAnswer, type ReviewPostId, type ReviewStatus } from "@/lib/review";
import type { DraftKind, Project } from "@/lib/types";
import { useFeature } from "@/lib/useFeatures";
import { useHosted } from "@/lib/useHosted";
import { CheckIcon, CopyIcon } from "./icons";
import { FORWARD } from "./PageMotion";
import { Button, inputClass } from "./ui";
import type { WorkspaceActions } from "./Workspace";

/**
 * Client review on the shoot page (Studio). "Share for review" makes a
 * link the photographer sends to their client; the client approves each
 * post or says what to change, with no account (components/ClientReview).
 * Their answers show up here, and a request for changes can be handed
 * straight to a rewrite. Once they approve everything they may leave kind
 * words: shown here, and, when they said they may be quoted, one tap from a
 * quote post (lib/testimonials.ts). Your Google review page, asked for
 * here, is offered to them after their kind words.
 *
 * The server keeps only a fingerprint of the link, so the address itself
 * is remembered on this device, to copy again later.
 */

const DRAFT_OF: Record<ReviewPostId, DraftKind> = { post: "carousel", blog: "blog", tiktok: "reel" };

/** Where this device remembers a shoot's review link while it works. */
const linkKey = (projectId: string) => `cc-review-link:${projectId}`;

function rememberedLink(projectId: string): string | null {
  try {
    const raw = JSON.parse(localStorage.getItem(linkKey(projectId)) ?? "null") as { url?: unknown; expiresAt?: unknown } | null;
    if (typeof raw?.url === "string" && typeof raw.expiresAt === "string" && Date.parse(raw.expiresAt) > Date.now()) return raw.url;
  } catch {
    // Not remembered: they can share again.
  }
  return null;
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function ReviewLinkPanel({ project, actions }: { project: Project; actions: WorkspaceActions }) {
  const hosted = useHosted();
  const plan = usePlan();
  const [status, setStatus] = useState<ReviewStatus | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const [quoting, setQuoting] = useState(false);
  const locked = !!plan && !PLANS[plan.plan].features.has("reviewLinks");
  // Shown only once links open for clients, and kind words only once they can be saved (lib/readiness.ts).
  const ready = useFeature("reviewLinks");
  const kindWords = useFeature("kindWords");

  const refresh = useCallback(() => {
    api<ReviewStatus>(`/api/projects/${project.id}/review`)
      .then((next) => {
        setStatus(next);
        setUrl(next.link ? rememberedLink(project.id) : null);
      })
      .catch(() => undefined);
  }, [project.id]);

  // Answers arrive while the photographer works: check again when they come back to the tab.
  useEffect(() => {
    if (!ready) return;
    refresh();
    const onFocus = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onFocus);
    return () => document.removeEventListener("visibilitychange", onFocus);
  }, [refresh, ready]);

  const share = async () => {
    if (locked) {
      askUpgrade({ plan: "studio", message: "Client review links come with Studio." });
      return;
    }
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const made = await api<{ path: string; expiresAt: string }>(`/api/projects/${project.id}/review`, jsonRequest("POST", {}));
      const full = new URL(made.path, window.location.origin).href;
      try {
        localStorage.setItem(linkKey(project.id), JSON.stringify({ url: full, expiresAt: made.expiresAt }));
      } catch {
        // Shown now; not remembered for later.
      }
      setUrl(full);
      setStatus({ link: { createdAt: new Date().toISOString(), expiresAt: made.expiresAt }, answers: [], words: null });
      await copyText(full)
        .then(() => setCopied(true))
        .catch(() => undefined);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/projects/${project.id}/review`, jsonRequest("DELETE", {}));
      try {
        localStorage.removeItem(linkKey(project.id));
      } catch {
        // Nothing remembered.
      }
      setUrl(null);
      setStatus((s) => (s ? { ...s, link: null } : s));
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** Hands the client's note to the writer: the draft's words are marked "change this" with their note, then rewritten. */
  const rewrite = async (answer: ReviewAnswer) => {
    const kind = DRAFT_OF[answer.post];
    const note = `My client asked: ${answer.comment}`;
    const ok = await actions.run(`feedback:${kind}`, () =>
      api<{ project: Project }>(
        `/api/projects/${project.id}/feedback`,
        jsonRequest("POST", { kind, component: "writing", verdict: "reject", text: note, scope: "draft" }),
      ),
    );
    if (ok) await actions.run(`revise:${kind}`, () => api<{ project: Project }>(`/api/projects/${project.id}/revise`, jsonRequest("POST", { kind })));
  };

  /** Turns the client's kind words into a quote post, then opens it. */
  const quotePost = async () => {
    setQuoting(true);
    setError(null);
    try {
      const { project: made } = await api<{ project: Project }>(`/api/projects/${project.id}/quote-post`, jsonRequest("POST", {}));
      router.push(`/projects/${made.id}`, { transitionTypes: FORWARD });
    } catch (cause) {
      setError((cause as Error).message);
      setQuoting(false);
    }
  };

  const link = status?.link ?? null;
  const answers = status?.answers ?? [];
  const words = kindWords ? (status?.words ?? null) : null;

  if (!ready) return null;

  return (
    <section className="cc-card cc-rise" aria-labelledby="client-review-title" data-guide="client-review">
      <h2 id="client-review-title">
        Client review
        {locked && <span className="cc-mono !ml-auto">Studio</span>}
      </h2>

      {!link ? (
        <p className="text-sm text-stone-600">
          Send your client a link to these posts. They approve each one or say what to change, with no account, and their answers show up here.
        </p>
      ) : (
        <div className="grid gap-2 text-sm text-stone-700">
          <p className="m-0">
            Shared {shortDate(link.createdAt)}. The link works until {shortDate(link.expiresAt)} and shows the posts as they were when you shared them.
            {!hosted && " This copy of the app runs on your computer, so the link only opens here."}
          </p>
          {url ? (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <code className="min-w-0 max-w-full flex-1 truncate rounded-md bg-[var(--ground)] px-2 py-1.5 text-xs">{url}</code>
              <Button
                variant="quiet"
                onClick={() =>
                  void copyText(url)
                    .then(() => setCopied(true))
                    .catch(() => undefined)
                }
              >
                <CopyIcon /> {copied ? "Copied" : "Copy link"}
              </Button>
            </div>
          ) : (
            <p className="m-0 text-xs text-stone-500">The link was shown on the device that shared it. Share again for a new one here.</p>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {link && (
          <Button variant="quiet" disabled={busy} onClick={() => void stop()}>
            Stop sharing
          </Button>
        )}
        <Button variant={link ? "secondary" : "primary"} disabled={busy} onClick={() => void share()}>
          {busy ? "Making the link…" : link ? "Share again with my latest edits" : "Share for review"}
        </Button>
      </div>
      {copied && !busy && (
        <p className="cc-rise m-0 text-xs text-stone-500" role="status">
          Link copied. Paste it into an email or message to your client.
        </p>
      )}
      {error && (
        <p className="cc-rise m-0 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}

      {answers.length > 0 && (
        <ul className="grid gap-2 border-t border-[var(--line)] pt-3" aria-label="Your client's answers">
          {answers.map((answer) => (
            <li key={answer.post} className="grid gap-1 text-sm">
              <span className="flex flex-wrap items-center gap-x-2">
                {answer.verdict === "approve" && <CheckIcon className="h-4 w-4 text-emerald-700" />}
                <b className="font-medium text-stone-900">{answerLine(answer)}</b>
                <span className="cc-mono">{shortDate(answer.at)}</span>
              </span>
              {answer.verdict === "changes" && (
                <>
                  <span className="text-stone-700">“{answer.comment}”</span>
                  {project[DRAFT_OF[answer.post]] && (
                    <span>
                      <Button variant="quiet" disabled={actions.busy !== null} onClick={() => void rewrite(answer)}>
                        Rewrite with this note
                      </Button>
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {words && (
        <figure className="cc-rise m-0 grid gap-2 border-t border-[var(--line)] pt-3 text-sm" aria-label="Your client's kind words">
          <blockquote className="m-0 whitespace-pre-wrap border-l-2 border-[var(--you)] pl-3 fs-15 text-stone-900">“{words.text}”</blockquote>
          <figcaption className="text-stone-600">
            {words.name || "Your client"}, {shortDate(words.at)} · {words.share ? "OK to quote" : "Just for you, not to be posted"}
          </figcaption>
          {words.share && (
            <span>
              <Button variant="primary" disabled={quoting || actions.busy !== null} onClick={() => void quotePost()}>
                {quoting ? "Making it…" : "Make a quote post"}
              </Button>
            </span>
          )}
        </figure>
      )}

      {!locked && kindWords && <GoogleReviewLink />}
    </section>
  );
}

/**
 * Your Google review page, offered to clients after they leave kind words.
 * Saved to settings (lib/settings.ts) when you leave the box; only Google's
 * own addresses are accepted (lib/testimonials.ts).
 */
function GoogleReviewLink() {
  const [value, setValue] = useState<string | null>(null);
  const [saved, setSaved] = useState("");
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    api<{ settings: { googleReview?: string } }>("/api/settings")
      .then((r) => {
        setValue(r.settings.googleReview ?? "");
        setSaved(r.settings.googleReview ?? "");
      })
      .catch(() => setValue(""));
  }, []);

  const save = async () => {
    const next = (value ?? "").trim();
    if (next === saved) return;
    try {
      const r = await api<{ settings: { googleReview: string } }>("/api/settings", jsonRequest("PATCH", { googleReview: next }));
      setSaved(r.settings.googleReview);
      setValue(r.settings.googleReview);
      setNote({ text: next ? "Saved. New review links will offer it." : "Removed." });
    } catch (cause) {
      setNote({ text: (cause as Error).message, error: true });
    }
  };

  if (value === null) return null;
  return (
    <div className="grid gap-1 border-t border-[var(--line)] pt-3 text-sm text-stone-700">
      <label htmlFor="google-review-link" className="font-medium text-stone-900">
        Your Google review link
      </label>
      <input
        id="google-review-link"
        type="url"
        inputMode="url"
        className={`${inputClass} max-w-md`}
        value={value}
        placeholder="https://g.page/r/…/review"
        aria-describedby="google-review-hint"
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => void save()}
      />
      <p id="google-review-hint" className="m-0 text-xs text-stone-500">
        Clients who leave kind words are asked to review you on Google too. Find the link in your Google Business Profile under &quot;Ask for reviews&quot;.
      </p>
      {note && (
        <p key={note.text} role={note.error ? "alert" : "status"} className={`cc-rise m-0 text-xs ${note.error ? "text-red-700" : "text-stone-600"}`}>
          {note.text}
        </p>
      )}
    </div>
  );
}
