"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { METRICS, metricHref, postLines, postTraits, postVerdict, shown, type PostLine } from "@/lib/postStats";
import type { MeasuredPost } from "@/lib/social/results";
import { PLATFORM_NAMES } from "@/lib/social/accounts";
import { OpenIcon } from "./icons";
import { FORWARD } from "./PageMotion";
import { BrandMark } from "./platformIcons";
import { BackTo, ResultsLocked, postDay, usePeriod, useResultsData } from "./ResultsView";
import { photoUrl } from "./ShootQueue";

/**
 * One published post's results (/results/post/<id>): a sentence on how it
 * did, then every number its platform shared, each against your usual post
 * there and each a link to that measure's page, then what the post was like
 * (time, opening, length, photos, hashtags) and links to see it on the
 * platform or open its shoot.
 */
export function ResultPostView() {
  const id = decodeURIComponent(String(useParams<{ id: string }>()?.id ?? ""));
  const { data, error, locked, loading } = useResultsData();
  const [, , query] = usePeriod();
  const post = data?.measured.find((p) => p.id === id) ?? null;

  return (
    <div className="cc-rise grid grid-cols-[minmax(0,1fr)] gap-4">
      <BackTo href={`/results${query}`}>Results</BackTo>
      {locked && <ResultsLocked title="See how every post does">Every post that goes out through the app gets its own page with how it did.</ResultsLocked>}
      {error && (
        <p className="m-0 text-sm text-[var(--danger)]" role="alert">
          {error}
        </p>
      )}
      {loading && <p className="cc-sub">Reading your post…</p>}
      {data && !post && (
        <section className="cc-card">
          <h1 className="cc-h !m-0">No results for this post</h1>
          <p className="m-0 text-sm text-[var(--ink-muted)]">It may still be waiting for results (I read them a day after posting), or it&apos;s older than 4 months.</p>
        </section>
      )}
      {data && post && <PostBody post={post} lines={postLines(post, data)} query={query} />}
    </div>
  );
}

function PostBody({ post, lines, query }: { post: MeasuredPost; lines: PostLine[]; query: string }) {
  const traits = postTraits(post);
  const title = post.text.split(/\n+/).find((l) => l.trim())?.trim() || post.projectName;
  return (
    <>
      <header className={`grid gap-3 ${post.coverPhotoId ? "sm:grid-cols-[120px_minmax(0,1fr)]" : ""}`}>
        {post.coverPhotoId && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl(post.projectId, post.coverPhotoId)} alt="" className="aspect-square w-full max-w-[120px] rounded-[12px] object-cover" />
        )}
        <div className="grid content-start gap-1.5">
          <p className="m-0 flex items-center gap-2 text-[13px] text-[var(--ink-muted)]">
            <BrandMark brand={post.platform} className="h-4 w-4" /> {PLATFORM_NAMES[post.platform]} · {postDay(post.publishedAt)} · {post.projectName}
          </p>
          <h1 className="m-0 font-display text-[22px] font-bold leading-snug tracking-[-0.01em] text-[var(--ink)]">{quoted(title.length > 140 ? `${title.slice(0, 139)}…` : title)}</h1>
        </div>
      </header>

      <section className="cc-card grid-cols-[minmax(0,1fr)]" aria-labelledby="p-short">
        <h2 id="p-short">How it did</h2>
        <p className="m-0 text-[16px] leading-snug text-[var(--ink)]">{postVerdict(post, lines)}</p>
        <ul className="m-0 grid list-none gap-x-6 gap-y-1 p-0 sm:grid-cols-2">
          {lines.map((l) => (
            <li key={l.metric}>
              <Link
                href={`${metricHref(l.metric)}${query}`}
                transitionTypes={FORWARD}
                className="grid min-h-[44px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-[10px] px-2 py-1.5 hover:bg-[var(--raised)]"
              >
                <span className="grid min-w-0">
                  <span className="text-[14.5px] font-medium text-[var(--ink)]">{METRICS[l.metric].name}</span>
                  {l.against && <span className="text-[13px] text-[var(--ink-muted)]">{l.against.charAt(0).toUpperCase() + l.against.slice(1)}</span>}
                </span>
                <span className="font-display text-[20px] font-bold tabular-nums text-[var(--ink)]">{shown(l.metric, l.value)}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="m-0 text-[12.5px] text-[var(--ink-muted)]">Tap a number to see what it means. {PLATFORM_NAMES[post.platform]} doesn&apos;t share every number with apps, so some may be missing.</p>
      </section>

      {traits.length > 0 && (
        <section className="cc-card" aria-labelledby="p-like">
          <h2 id="p-like">What the post was like</h2>
          <ul className="m-0 grid list-disc gap-1 pl-5 text-[14.5px] text-[var(--ink)]">
            {traits.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <p className="m-0 text-[13px] text-[var(--ink-muted)]">I compare these across your posts to find what works for you (shown on Results).</p>
        </section>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <Link href={`/projects/${encodeURIComponent(post.projectId)}`} transitionTypes={FORWARD} className="cc-b cc-b-sm">
          Open the shoot
        </Link>
        {post.url && (
          <a href={post.url} target="_blank" rel="noreferrer" className="cc-b cc-b-sm cc-b-go">
            See it on {PLATFORM_NAMES[post.platform]} <OpenIcon className="h-4 w-4" />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </div>
    </>
  );
}


/** The post's words in quotes, unless they already start with one. */
function quoted(text: string): string {
  return /^["“'‘]/.test(text) ? text : `“${text}”`;
}
