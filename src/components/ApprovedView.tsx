"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { ApprovedKind, ApprovedPost } from "@/lib/approved";
import { api, copyText } from "@/lib/client";
import { BlogIcon, CopyIcon, ReelIcon, SocialIcon } from "./icons";
import { FORWARD } from "./PageMotion";
import { inputClass } from "./ui";

export const KIND_LABEL: Record<ApprovedKind, string> = { social: "Social post", blog: "Blog post", tiktok: "TikTok" };
const FILTERS: { value: ApprovedKind | "all"; label: string }[] = [
  { value: "all", label: "All" },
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

/** One approved post: its photo, what it is, the start of it, and Copy. */
export function ApprovedRow({ post }: { post: ApprovedPost }) {
  const [copied, setCopied] = useState(false);
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 rounded-[20px] border border-stone-200 bg-surface p-3.5 shadow-[var(--shadow-float)]">
      {post.photoId ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/projects/${post.projectId}/photos/${post.photoId}?size=thumb`}
          alt=""
          className="h-14 w-14 rounded-[11px] object-cover"
        />
      ) : (
        <span className="grid h-14 w-14 place-items-center rounded-[11px] bg-stone-100 text-stone-500">
          <KindIcon kind={post.kind} className="h-5 w-5" />
        </span>
      )}
      <Link href={`/projects/${post.projectId}`} transitionTypes={FORWARD} className="min-w-0">
        <span className="flex items-center gap-2 truncate font-mono text-[11.5px] uppercase tracking-[0.06em] text-stone-500">
          <KindIcon kind={post.kind} className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">
            {KIND_LABEL[post.kind]} · {post.projectName}
          </span>
        </span>
        <span className="mt-1 block truncate font-medium text-stone-900">{post.title || "Untitled"}</span>
      </Link>
      <button
        type="button"
        onClick={() => {
          void copyText(post.text).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
          });
        }}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] px-3 text-sm font-medium text-stone-700 hover:bg-stone-100"
      >
        <CopyIcon />
        <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      </button>
    </li>
  );
}

/** Every post you've approved, with filters and search. */
export function ApprovedView() {
  const posts = useApproved();
  const [filter, setFilter] = useState<ApprovedKind | "all">("all");
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    if (!Array.isArray(posts)) return [];
    const q = query.trim().toLowerCase();
    return posts.filter(
      (p) =>
        (filter === "all" || p.kind === filter) &&
        (!q || `${p.projectName} ${p.title} ${p.text}`.toLowerCase().includes(q)),
    );
  }, [posts, filter, query]);

  if (posts === "error") return <p className="text-stone-600">Couldn&apos;t load your approved posts. Try again in a moment.</p>;
  if (posts === null) return <p className="text-stone-600">Loading…</p>;
  if (posts.length === 0) {
    return (
      <p className="text-stone-600">
        Nothing approved yet. When you approve a post on a shoot, it shows up here so you can find and copy it later.
      </p>
    );
  }
  return (
    <div className="cc-loaded">
      <div className="flex flex-wrap items-center gap-3">
        <div role="radiogroup" aria-label="Show" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              role="radio"
              aria-checked={filter === f.value}
              onClick={() => setFilter(f.value)}
              className={`min-h-10 rounded-xl border px-3.5 text-sm ${
                filter === f.value ? "border-stone-900 bg-stone-900 text-stone-50" : "border-stone-200 bg-surface text-stone-800 hover:bg-stone-100"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search posts"
          aria-label="Search approved posts"
          className={`${inputClass} min-w-[12rem] flex-1`}
        />
      </div>
      {shown.length === 0 ? (
        <p className="mt-6 text-stone-600">No posts match.</p>
      ) : (
        <ul className="mt-6 grid gap-2.5">
          {shown.map((post) => (
            <ApprovedRow key={post.id} post={post} />
          ))}
        </ul>
      )}
    </div>
  );
}
