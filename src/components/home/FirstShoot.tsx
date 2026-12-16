"use client";

import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { api, jsonRequest } from "@/lib/client";
import { MIN_PHOTOS, firstMake, photosAsk } from "@/lib/firstSetup";
import { planChanged, usePlan } from "@/lib/planClient";
import { dayName } from "@/lib/shootNames";
import type { Project } from "@/lib/types";
import { MAX_PHOTOS, PHOTO_ACCEPT, isPhotoFile, uploadPhotos } from "../sections";
import type { WorkspaceActions } from "../Workspace";

/**
 * Setup's first step on Home, for someone with no shoots yet (the
 * prototype's "Show me your photos."): drop or choose the photos you'd show
 * a client, four or more, and he starts reading them. Or try the sample
 * shoot. Nothing else is asked first: the rest of setup happens on the
 * real pieces (lib/firstSetup.ts).
 *
 * The photos go in the same way as everywhere else (uploadPhotos in
 * sections.tsx: a working copy, a thumbnail, and the untouched original).
 */
export function FirstShoot({
  onMade,
  onSample,
  first = true,
  pick = 0,
  children,
}: {
  onMade: (projectId: string, sample: boolean) => void;
  onSample: () => void;
  /** The very first shoot (setup): "Show me your photos." Otherwise a new shoot from Home. */
  first?: boolean;
  /** Bumped by his "Choose photos" button: opens the picker. */
  pick?: number;
  /** Under the drop box: earlier shoots, when there are any. */
  children?: ReactNode;
}) {
  const plan = usePlan();
  const [picked, setPicked] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const urls = useThumbs(picked);
  const make = firstMake(plan?.plan ?? null);
  useEffect(() => {
    if (pick > 0) picker.current?.click();
  }, [pick]);

  const add = (files: FileList | File[] | null) => {
    const photos = [...(files ?? [])].filter(isPhotoFile);
    setError("");
    if (!photos.length) {
      setNote("Those weren't photos. JPEG, PNG, HEIC and DNG all work.");
      return;
    }
    const next = [...picked, ...photos.filter((f) => !picked.some((p) => p.name === f.name && p.size === f.size))];
    setNote(next.length > MAX_PHOTOS ? `I took the first ${MAX_PHOTOS}. That's plenty to find the story.` : "");
    const kept = next.slice(0, MAX_PHOTOS);
    setPicked(kept);
    if (kept.length >= MIN_PHOTOS) void start(kept);
  };

  async function start(files: File[]) {
    setBusy("Making the shoot");
    try {
      const { project } = await api<{ project: Project }>("/api/projects", jsonRequest("POST", { name: dayName(), make }));
      planChanged();
      let current = project;
      let done = 0;
      const problems: string[] = [];
      const actions = {
        run: async (_label: string, action: () => Promise<{ project: Project }>) => {
          try {
            current = (await action()).project;
            return true;
          } catch (e) {
            problems.push((e as Error).message);
            return false;
          }
        },
      } as unknown as WorkspaceActions;
      for (const file of files) {
        setBusy(`Adding your photos, ${done + 1} of ${files.length}`);
        await uploadPhotos(current, actions, [file], (m) => problems.push(m));
        done++;
      }
      const got = await api<{ project: Project }>(`/api/projects/${project.id}`);
      if (got.project.photos.length < MIN_PHOTOS) {
        setBusy(null);
        setError(problems[0] ?? "Some photos didn't go in. Try choosing them again.");
        return;
      }
      onMade(project.id, false);
    } catch (e) {
      setBusy(null);
      setError((e as Error).message || "That didn't work. Try again.");
    }
  }

  const onDrop = (e: DragEvent) => {
    if (![...e.dataTransfer.types].includes("Files")) return;
    e.preventDefault();
    setOver(false);
    if (!busy) add(e.dataTransfer.files);
  };

  const ask = photosAsk(picked.length);
  return (
    <div className="nh-inner nh-in" data-plain>
      <div className="nh-story">
        <h1 className="nh-hello nh-serif">{first ? "Show me your photos." : "Bring in a shoot."}</h1>
        <p className="nh-sub">Pick the photos you&apos;d show a client. Four is enough to start. I only look. I never change them.</p>
      </div>
      <section
        className="nh-drop"
        data-over={over ? "" : undefined}
        aria-label="Your photos"
        onDragOver={(e) => {
          if (![...e.dataTransfer.types].includes("Files")) return;
          e.preventDefault();
          if (!busy) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        {urls.length > 0 ? (
          <div className="nh-picked" aria-hidden>
            {urls.map((u, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={u} src={u} alt="" style={{ animationDelay: `${i * 40}ms` }} />
            ))}
          </div>
        ) : (
          <svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="6" y="12" width="26" height="22" rx="4" />
            <path d="M12 8h22a4 4 0 0 1 4 4v18" />
            <path d="M6 28l8-8 6 6 4-4 8 8" />
          </svg>
        )}
        <h2>{busy ? "Bringing them in" : ask.title}</h2>
        <p role="status">{busy ?? ask.line}</p>
        {!busy && (
          <button type="button" className="nh-primary" onClick={() => picker.current?.click()}>
            {picked.length ? "Add more photos" : "Choose photos"}
          </button>
        )}
        <input
          ref={picker}
          type="file"
          accept={PHOTO_ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            add(e.target.files);
            e.target.value = "";
          }}
        />
        {note && <p className="nh-note">{note}</p>}
        {error && (
          <p className="nh-error" role="alert">
            {error}
          </p>
        )}
      </section>
      {!busy && first && (
        <button type="button" className="nh-text" onClick={onSample}>
          No photos on this device? Try a sample shoot
        </button>
      )}
      {!busy && children}
    </div>
  );
}

/** Small previews of the chosen photos, let go when they change. */
function useThumbs(files: File[]): string[] {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const made = files.slice(0, MAX_PHOTOS).map((f) => URL.createObjectURL(f));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrls(made);
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);
  return urls;
}
