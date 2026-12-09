"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ApprovedKind, ApprovedPost } from "@/lib/approved";
import type { ShootGroups } from "@/lib/shootGroups";
import { Seg, inputClass } from "./ui";
import { api, copyText } from "@/lib/client";
import { BlogIcon, ReelIcon, SocialIcon } from "./icons";
import { FORWARD } from "./PageMotion";
import { scrollPageTo } from "@/lib/pageScroll";

/**
 * The Approved page: every post you approved, grouped Today / This week /
 * Earlier, with a search, a filter by kind, and a detail view for one post.
 * Also exports helpers that Home and the learning page reuse.
 */

export const KIND_LABEL: Record<ApprovedKind, string> = { social: "Social post", blog: "Blog post", tiktok: "TikTok" };
const FILTERS: { value: ApprovedKind | "all"; label: string }[] = [
  { value: "all", label: "All posts" },
  { value: "social", label: "Social" },
  { value: "blog", label: "Blog" },
  { value: "tiktok", label: "TikTok" },
];

export function KindIcon({ kind, className }: { kind: ApprovedKind; className?: string }) {
  if (kind === "blog") return <BlogIcon className={className} />;
  if (kind === "tiktok") return <ReelIcon className={className} />;
  return <SocialIcon className={className} />;
}

/** Loads every approved post once. */
export function useApproved(): ApprovedPost[] | null | "error" {
  const [posts, setPosts] = useState<ApprovedPost[] | null | "error">(null);
  useEffect(() => {
    api<{ posts: ApprovedPost[] }>("/api/approved")
      .then((r) => setPosts(r.posts))
      .catch(() => setPosts("error"));
  }, []);
  return posts;
}

const DAY = 86_400_000;

/** The post's title as a list shows it: its first sentence, at most 90 characters (as the prototype). */
function shortTitle(post: ApprovedPost): string {
  const first = (post.title || "").split(/(?<=[.!?])\s/)[0].trim();
  return first.length > 90 ? `${first.slice(0, 89).trimEnd()}…` : first || "Untitled";
}
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
/** Whole calendar days between then and now (0 = today). */
const daysAgo = (at: string) => Math.round((startOfDay(new Date()) - startOfDay(new Date(at))) / DAY);

/** "Today, 3:20 PM", "Yesterday, 9:05 AM", "Tuesday, 6:00 PM" or "Nov 28", as the prototype says it. */
export function approvedWhen(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  const days = daysAgo(at);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (days <= 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  if (days < 7) return `${d.toLocaleDateString([], { weekday: "long" })}, ${time}`;
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

const GROUPS: [string, (days: number) => boolean][] = [
  ["Today", (days) => days <= 0],
  ["This week", (days) => days < 7],
  ["Earlier", () => true],
];

const thumb = (post: ApprovedPost, size: "thumb" | "full" = "thumb") =>
  post.photoId ? `/api/projects/${post.projectId}/photos/${post.photoId}${size === "thumb" ? "?size=thumb" : ""}` : null;

/** Where it goes, in words. (A social post can go to any platform, so no one platform's logo stands for it.) */
function KindMark({ kind }: { kind: ApprovedKind }) {
  return <span className="cc-mono fs-11">{kind === "blog" ? "Blog" : kind === "tiktok" ? "TikTok" : "Social"}</span>;
}

/** One approved post, opened: its photo, the words to copy, and a way back to the shoot. */
function ApprovedDetail({ post, onBack }: { post: ApprovedPost; onBack: () => void }) {
  const [copied, setCopied] = useState(false);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    back.current?.focus();
    scrollPageTo({ top: 0 });
  }, []);
  const src = thumb(post, "full");
  const when = approvedWhen(post.at);
  return (
    <div className="cc-loaded grid gap-6">
      <div className="cc-rhead">
        <div className="min-w-0">
          <button ref={back} type="button" className="cc-back" onClick={onBack}>
            ← Approved
          </button>
          <h1 className="cc-h mb-1 break-words">{shortTitle(post)}</h1>
          <span className="cc-mono">
            {post.projectName} · {KIND_LABEL[post.kind]}
          </span>
        </div>
      </div>
      <div className="cc-desk">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" className="w-full rounded-[18px] border border-[var(--line)] object-cover shadow-[var(--shadow-float)]" />
        ) : (
          <div className="cc-aempty grid min-h-48 place-items-center">
            <KindIcon kind={post.kind} className="h-8 w-8" />
          </div>
        )}
        <div className="grid content-start gap-4">
          {when && (
            <span className="cc-when">
              <i aria-hidden />
              Approved {when.replace(/^(Today|Yesterday)/, (m) => m.toLowerCase())}
            </span>
          )}
          <div className="cc-ro" aria-label={`${KIND_LABEL[post.kind]} text`}>
            {post.text}
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              className="cc-b cc-b-go"
              onClick={() => {
                void copyText(post.text).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1600);
                });
              }}
            >
              <span aria-live="polite">{copied ? "Copied" : "Copy text"}</span>
            </button>
            <Link href={`/projects/${post.projectId}`} transitionTypes={FORWARD} className="cc-b">
              Open the shoot
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Every post you've approved: filters and search, grouped by when, each one opens. `embedded`: inside Shoots, under its own title. */
export function ApprovedView({ embedded = false }: { embedded?: boolean }) {
  const posts = useApproved();
  const [filter, setFilter] = useState<ApprovedKind | "all">("all");
  /** By date (Today, This week, Earlier) or by shoot (your groups, then each shoot, then its posts). */
  const [sortBy, setSortBy] = useState<"date" | "shoot">("date");
  const [shootGroups, setShootGroups] = useState<ShootGroups | null>(null);
  useEffect(() => {
    if (sortBy !== "shoot" || shootGroups) return;
    api<ShootGroups>("/api/shoots/groups")
      .then(setShootGroups)
      .catch(() => setShootGroups({ groups: [], of: {} }));
  }, [sortBy, shootGroups]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const lastOpen = useRef<string | null>(null);

  const matching = useMemo(() => {
    if (!Array.isArray(posts)) return [];
    const q = query.trim().toLowerCase();
    return posts
      .filter((p) => (filter === "all" || p.kind === filter) && (!q || `${p.projectName} ${p.title} ${p.text}`.toLowerCase().includes(q)))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }, [posts, filter, query]);

  const groups = useMemo(() => {
    const used = new Set<string>();
    return GROUPS.map(([label, fits]) => {
      const items = matching.filter((p) => !used.has(p.id) && fits(daysAgo(p.at)));
      items.forEach((p) => used.add(p.id));
      return { label, items };
    }).filter((g) => g.items.length > 0);
  }, [matching]);

  /** By shoot: each of your groups (then "Not in a group"), each shoot in it newest first, each shoot's posts under it. */
  const byShoot = useMemo(() => {
    const g = shootGroups ?? { groups: [], of: {} };
    const shoots = new Map<string, { id: string; name: string; items: ApprovedPost[] }>();
    for (const p of matching) {
      const shoot = shoots.get(p.projectId) ?? { id: p.projectId, name: p.projectName, items: [] };
      shoot.items.push(p);
      shoots.set(p.projectId, shoot);
    }
    const sections = [...g.groups, { id: "", name: g.groups.length ? "Not in a group" : "" }].map((group) => ({
      ...group,
      shoots: [...shoots.values()].filter((s) => (g.of[s.id] && g.groups.some((x) => x.id === g.of[s.id]) ? g.of[s.id] : "") === group.id),
    }));
    return sections.filter((section) => section.shoots.length > 0);
  }, [matching, shootGroups]);
  // Coming back from a post puts focus back on its row.
  useEffect(() => {
    if (open === null && lastOpen.current) {
      document.querySelector<HTMLElement>(`[data-approved-row="${CSS.escape(lastOpen.current)}"]`)?.focus();
    }
  }, [open]);

  const selected = open && Array.isArray(posts) ? posts.find((p) => p.id === open) : undefined;
  if (selected) return <ApprovedDetail post={selected} onBack={() => setOpen(null)} />;

  const row = (post: ApprovedPost) => {
    const src = thumb(post);
    return (
      <button
        key={post.id}
        type="button"
        className="cc-arow"
        data-approved-row={post.id}
        onClick={() => {
          lastOpen.current = post.id;
          setOpen(post.id);
        }}
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" decoding="async" />
        ) : (
          <span className="cc-arow-blank" aria-hidden>
            <KindIcon kind={post.kind} className="h-5 w-5" />
          </span>
        )}
        <div>
          <b>{shortTitle(post)}</b>
          <small>
            {post.projectName} · {KIND_LABEL[post.kind]} · {approvedWhen(post.at)}
          </small>
        </div>
        <span className="cc-arow-kind">
          <KindMark kind={post.kind} />
        </span>
      </button>
    );
  };

  const empty = (text: string) => <div className="cc-aempty">{text}</div>;
  return (
    <div className="grid gap-4">
      {!embedded && (
        <div>
          <h1 className="cc-h mb-1.5">Approved</h1>
          <p className="cc-sub">Everything you&apos;ve said yes to. Open one to see it again or copy the words.</p>
        </div>
      )}
      {posts === "error" ? (
        empty("Couldn't load your approved posts. Try again in a moment.")
      ) : posts === null ? (
        <p className="cc-sub">Loading…</p>
      ) : (
        <>
          {/* Chips, as in the Dec 9 preview; the search sits under them. */}
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show" data-guide="approved">
            {FILTERS.map((f) => (
              <button key={f.value} type="button" className="cc-chip" aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}>
                {f.label}
              </button>
            ))}
          </div>
          {posts.length > 0 && (
            <input
              type="search"
              className={inputClass}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search your posts"
              aria-label="Search your approved posts"
            />
          )}
          {posts.length > 0 && <Seg
            label="Sort by"
            small
            value={sortBy}
            options={[
              ["date", "By date"],
              ["shoot", "By shoot"],
            ]}
            onChange={setSortBy}
            className="w-fit"
          />}
          {matching.length === 0
            ? empty(posts.length === 0 ? "Nothing here yet. Posts you approve show up here." : "Nothing matches that.")
            : sortBy === "shoot"
              ? byShoot.map((section) => (
                  <section key={section.id || "none"} className="cc-agrp" aria-label={section.name || "Your shoots"}>
                    {section.name && <span>{section.name.toUpperCase()}</span>}
                    {section.shoots.map((shoot) => (
                      <div key={shoot.id} className="cc-ashoot">
                        <Link href={`/projects/${shoot.id}`} transitionTypes={FORWARD} className="cc-ashoot-name">
                          {shoot.name}
                          <small>
                            {shoot.items.length} {shoot.items.length === 1 ? "post" : "posts"}
                          </small>
                        </Link>
                        {shoot.items.map(row)}
                      </div>
                    ))}
                  </section>
                ))
              : groups.map((g) => (
                <section key={g.label} className="cc-agrp" aria-label={g.label}>
                  <span>{g.label.toUpperCase()}</span>
                  {g.items.map(row)}
                </section>
              ))}
        </>
      )}
    </div>
  );
}
