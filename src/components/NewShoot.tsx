"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { ApiError, api, jsonRequest, resizeImage, snapshotFiles } from "@/lib/client";
import { bornSoon } from "@/lib/companion/born";
import { companionHold, companionReact, companionSay } from "@/lib/companion/store";
import { askUpgrade, planChanged, usePlan } from "@/lib/planClient";
import { PLANS, planForOutput } from "@/lib/plans";
import { dayName, namesFromNote } from "@/lib/shootNames";
import { standingMake, type StandingAsk } from "@/lib/standingAsks";
import { OUTPUT_KINDS, type NoteTranscription, type OutputKind, type Project } from "@/lib/types";
import { FORWARD } from "./PageMotion";
import { MAX_PHOTOS, PHOTO_ACCEPT, VIDEO_ACCEPT, isPhotoFile, keepOriginal, originalProblem, requestPlayable } from "./sections";
import { Button, GrowingTextarea, Seg, buttonClass, inputClass } from "./ui";
import { RESUME_VOICE_EVENT, openFilePicker } from "./VoiceBar";
import { VoiceCommands } from "./VoiceContext";
import { VoiceNote } from "./VoiceNote";
import { isVideoFile, prepareVideoPoster } from "@/lib/videoClient";
import { SAMPLE_KEY, SAMPLE_MADE_EVENT, SAMPLE_NAME, SAMPLE_NOTE, SAMPLE_PHOTOS, SAMPLE_STEP_EVENT, type SampleStep } from "@/lib/companion/tourSample";
import { prefersReducedMotion } from "@/lib/companion/store";
import { ChevronDownIcon, PlayIcon } from "./icons";
import { Collapsible } from "./brand";
import { GalleryStart } from "./GalleryStart";
import { FirstShootHints } from "./companion/FirstShootHints";
import type { GalleryPreview } from "@/lib/gallery";
import { isZipFile, photosFromZip, zipNote } from "@/lib/zip";

/**
 * New shoot, in the browser. The main way in stays exporting from Lightroom
 * Classic or DaVinci Resolve; this is for everything else. Add photos (the
 * first is the cover), say who it's for and what to make, leave him a note,
 * and he writes the drafts in your voice on the shoot's page.
 *
 * Photos are opened here as they're added, so a file this browser can't open
 * (an iPhone photo outside Safari, say) is caught before anything is made.
 * Nothing is sent until Write: then the shoot is made, each photo goes up
 * (the app's copy, a small one for the screen, and the original untouched),
 * and the shoot opens and starts writing.
 *
 * The guided tour fills this page in with a sample shoot (its photos land
 * here, he types the note) through SAMPLE_STEP_EVENT; Write then makes the
 * sample with its posts already written (lib/sampleShoot.ts), not a real one.
 */

const MAKE: { kind: OutputKind; label: string; hint: string }[] = [
  { kind: "carousel", label: "Social post", hint: "Instagram, Facebook, X, Threads, LinkedIn and Bluesky" },
  { kind: "blog", label: "Blog post", hint: "For your website" },
  { kind: "reel", label: "TikTok", hint: "A short vertical video script" },
];

/** Photos sent for a name: the first few, small. */
const NAME_PHOTOS = 6;
const NAME_EDGE = 384;
const THUMB_EDGE = 640;
const THUMB_LIMIT = 300 * 1024;
const CREATOR_KEY = "cc-creator";

interface Picked {
  key: string;
  file: File;
  mediaKind: "image" | "video";
  durationSeconds?: number;
  /** What the app shows and the writer reads: resized (or video poster), location data gone. */
  working: Blob;
  thumb: Blob | null;
  url: string;
  videoUrl?: string;
}

interface Names {
  list: string[];
  at: number;
  why: string;
  busy: boolean;
  error: string | null;
  declined: string[];
}

type Progress = { what: string; done: number; of: number } | null;

const savedCreator = () => {
  try {
    return window.localStorage.getItem(CREATOR_KEY) || "studio";
  } catch {
    return "studio";
  }
};

function base64Of(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

const isMediaFile = (f: File) => isPhotoFile(f) || isVideoFile(f);

export function NewShoot() {
  const router = useRouter();
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [playingVideos, setPlayingVideos] = useState<Record<string, boolean>>({});
  const [opening, setOpening] = useState(0);
  const [name, setName] = useState("");
  const [mine, setMine] = useState(true);
  const [client, setClient] = useState("");
  /** For a client: write in your voice (naming them), or in theirs, on their own accounts (Studio). */
  const [theirVoice, setTheirVoice] = useState(false);
  const [make, setMake] = useState<OutputKind[]>(["carousel", "blog"]);
  /** Your standing asks (lib/standingAsks.ts): which posts a kind of shoot gets, picked as you name it. */
  const [standing, setStanding] = useState<StandingAsk[]>([]);
  /** The ask that picked what to make, shown under the choices; null once you pick yourself. */
  const [fromAsk, setFromAsk] = useState<string | null>(null);
  const pickedMake = useRef(false);
  const askPicked = useRef(false);
  useEffect(() => {
    api<{ asks: StandingAsk[] }>("/api/standing")
      .then((r) => setStanding(r.asks))
      .catch(() => setStanding([]));
  }, []);
  useEffect(() => {
    if (pickedMake.current || standing.length === 0) return;
    const wanted = standingMake(standing, { name });
    if (!wanted) {
      // The name no longer fits the ask that picked: back to the usual two.
      if (askPicked.current) {
        askPicked.current = false;
        setMake(["carousel", "blog"]);
        setFromAsk(null);
      }
      return;
    }
    askPicked.current = true;
    const ask = [...standing].reverse().find((a) => a.make.length === wanted.length && a.make.every((k) => wanted.includes(k)));
    // Follows the name as you type it; once you pick yourself, your choice stays.
    setMake(OUTPUT_KINDS.filter((k) => wanted.includes(k)));
    setFromAsk(ask?.text ?? null);
  }, [name, standing]);
  const plan = usePlan();
  /** Kinds of post the plan can make. Until the plan is known, everything shows as open; the server checks anyway. */
  const canMake = (kind: OutputKind) => !plan || PLANS[plan.plan].outputs.includes(kind);
  const shootsLeft = plan && plan.plan !== "studio" ? Math.max(0, plan.shootsLimit - plan.shootsUsed) : null;
  const [note, setNote] = useState("");
  // A spoken note keeps what the transcriber heard, as on the shoot page; typing over it after makes it typed.
  const [spoken, setSpoken] = useState<{ text: string; transcription: NoteTranscription } | null>(null);
  const [names, setNames] = useState<Names>({ list: [], at: 0, why: "", busy: false, error: null, declined: [] });
  const autoAsked = useRef(false);
  const nameNow = useRef(name);
  useEffect(() => {
    nameNow.current = name;
  }, [name]);
  // What he saw in each photo while naming the shoot, by photo key, so it isn't asked again.
  const seenBy = useRef(new Map<string, string[]>());
  const [problems, setProblems] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress>(null);
  // Once made, a retry carries on with the same shoot instead of making another.
  const made = useRef<{ project: Project; added: Map<string, string> } | null>(null);
  const [isMade, setIsMade] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [provider, setProvider] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  /** The client gallery link it's started from, if any (GalleryStart). */
  const [gallery, setGallery] = useState<GalleryPreview | null>(null);
  /** Said after a big gallery ZIP: how many photos it held and which were taken. */
  const [zipNotes, setZipNotes] = useState<string[]>([]);
  const [unzipping, setUnzipping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const videoPicker = useRef<HTMLInputElement>(null);
  /** A past shoot shared as a throwback (lib/throwback.ts): open, and the month it happened ("YYYY-MM"). */
  const [past, setPast] = useState(false);
  const [pastWhen, setPastWhen] = useState("");
  /** "More options": the name and who it's for, folded until wanted. */
  const [more, setMore] = useState(false);
  /** Filled in by the tour: Write makes the sample shoot (no upload, no AI, not counted). */
  const [sample, setSample] = useState(false);

  // "New shoot, Maya and Jordan" said on Home arrives as ?name=.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const said = query.get("name")?.trim();
    // Read once on arrival: the address isn't known while rendering ahead of time.
    if (said) setName(said.slice(0, 120));
    // Home's throwback card, "From an old gallery".
    if (query.get("throwback") === "1") setPast(true);
  }, []);

  useEffect(() => {
    api<{ transcription: { active: string } }>("/api/settings")
      .then((s) => setProvider(s.transcription.active))
      .catch(() => undefined);
  }, []);

  // The preview copies are this page's; let them go with it.
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const held = urls.current;
    return () => held.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  // Leaving while photos are going up would leave a half-made shoot.
  useEffect(() => {
    if (!busy) return;
    const stay = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [busy]);

  const locked = busy || isMade;

  // The tour drives the sample: photos land one by one, he fills in the name and what to make, and types the note.
  const addRef = useRef<(files: File[]) => Promise<void>>(async () => undefined);
  const photosRef = useRef(photos);
  const addingSample = useRef(false);
  const writingSample = useRef(false);
  useEffect(() => {
    photosRef.current = photos;
  });
  useEffect(() => {
    let gone = false;
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, prefersReducedMotion() ? 0 : ms));
    const onStep = async (event: Event) => {
      const detail = (event as CustomEvent<SampleStep>).detail;
      if (detail.step === "over") return setOver(detail.on);
      if (detail.step === "clear") {
        setSample(false);
        setMore(false);
        addingSample.current = false;
        setOver(false);
        // Back from the sample's page: the page may come back as it was left, mid "Opening your sample shoot".
        if (writingSample.current) {
          writingSample.current = false;
          setBusy(false);
          setProgress(null);
          setError(null);
        }
        if (!made.current) {
          photosRef.current.forEach((p) => URL.revokeObjectURL(p.url));
          setPhotos([]);
          setNote("");
          setName("");
          pickedMake.current = true;
          setMake(["carousel", "blog"]);
        }
        return;
      }
      setSample(true);
      if (detail.step === "photos") {
        // Once: asked twice (the upload played, and Next was pressed), they still go in only once.
        if (photosRef.current.length || addingSample.current) return;
        addingSample.current = true;
        const files = await Promise.all(
          SAMPLE_PHOTOS.map(async (photo) => new File([await (await fetch(photo.src)).blob()], photo.name, { type: "image/jpeg" })),
        );
        for (const file of files) {
          if (gone) return;
          await addRef.current([file]);
          await pause(260);
        }
      } else if (detail.step === "name") {
        setMore(true);
        setName(SAMPLE_NAME);
      } else if (detail.step === "make") {
        pickedMake.current = true;
        setMake(OUTPUT_KINDS.filter((kind) => canMakeRef.current(kind)));
      } else if (detail.step === "note") {
        // Typed a few words at a time, so it reads as him writing it.
        const words = SAMPLE_NOTE.split(" ");
        for (let i = 1; i <= words.length && !gone; i += 2) {
          setNote(words.slice(0, i).join(" "));
          await pause(70);
        }
        setNote(SAMPLE_NOTE);
      }
    };
    const handler = (event: Event) => void onStep(event).catch(() => undefined);
    addEventListener(SAMPLE_STEP_EVENT, handler);
    return () => {
      gone = true;
      removeEventListener(SAMPLE_STEP_EVENT, handler);
    };
  }, []);
  const canMakeRef = useRef(canMake);
  useEffect(() => {
    canMakeRef.current = canMake;
    addRef.current = (files) => add(files);
  });

  /** The tour's sample: made on the server with its posts already written, then opened. */
  async function writeSample() {
    writingSample.current = true;
    setBusy(true);
    setError(null);
    companionHold("new-shoot:write", "think");
    try {
      setProgress({ what: "Writing your sample posts", done: 0, of: 1 });
      const { project } = await api<{ project: Project }>("/api/projects/sample", jsonRequest("POST", { make: make.filter(canMake) }));
      try {
        localStorage.setItem(SAMPLE_KEY, project.id);
      } catch {
        // Only used to tidy up a sample left behind; the tour deletes it anyway.
      }
      setProgress({ what: "Opening your sample shoot", done: 1, of: 1 });
      companionHold("new-shoot:write", null);
      dispatchEvent(new CustomEvent(SAMPLE_MADE_EVENT, { detail: project.id }));
      router.push(`/projects/${project.id}`, { transitionTypes: FORWARD });
    } catch (cause) {
      companionHold("new-shoot:write", null);
      setError((cause as Error).message);
      setBusy(false);
      setProgress(null);
    }
  }

  async function add(files: FileList | File[] | null) {
    if (locked) return;
    const all = [...(files ?? [])];
    const zips = all.filter(isZipFile);
    const loose = all.filter((f) => !isZipFile(f));
    const list = loose.filter(isMediaFile);
    const skipped: string[] = [];
    const notes: string[] = [];
    if (loose.length > list.length) {
      skipped.push("Some of those weren't supported photos or videos.");
    }
    const room = MAX_PHOTOS - photos.length - opening;
    // A client gallery download: its photos are opened here, in the browser, and join the rest.
    if (zips.length && room <= 0) skipped.push(`A shoot holds up to ${MAX_PHOTOS} items.`);
    if (zips.length && room > 0) {
      setUnzipping(true);
      for (const zip of zips) {
        if (list.length >= room) break;
        try {
          const { files: inside, total } = await photosFromZip(zip, room - list.length);
          if (total === 0) skipped.push(`${zip.name} has no photos I can open.`);
          else if (total > inside.length) notes.push(zipNote(total, inside.length));
          list.push(...inside);
        } catch (cause) {
          skipped.push((cause as Error).message);
        }
      }
      setUnzipping(false);
    }
    setZipNotes(notes);
    if (list.length > room) {
      skipped.push(
        room <= 0
          ? `A shoot holds up to ${MAX_PHOTOS} items.`
          : `A shoot holds up to ${MAX_PHOTOS} items, so only the first ${room} were added.`,
      );
    }
    const taking = list.slice(0, Math.max(0, room));
    setProblems(skipped);
    setError(null);
    if (taking.length === 0) return;
    setOpening((n) => n + taking.length);
    for (const file of taking) {
      try {
        if (!isPhotoFile(file) && isVideoFile(file)) {
          const prepared = await prepareVideoPoster(file);
          const url = URL.createObjectURL(prepared.thumb ?? prepared.working);
          const videoUrl = URL.createObjectURL(file);
          urls.current.add(url);
          urls.current.add(videoUrl);
          setPhotos((prev) => [
            ...prev,
            {
              key: crypto.randomUUID(),
              file,
              mediaKind: "video",
              durationSeconds: prepared.durationSeconds,
              working: prepared.working,
              thumb: prepared.thumb,
              url,
              videoUrl,
            },
          ]);
        } else {
          const working = await resizeImage(file);
          const small = await resizeImage(working, THUMB_EDGE, 0.8).catch(() => null);
          const thumb = small && small.size <= THUMB_LIMIT ? small : null;
          const url = URL.createObjectURL(thumb ?? working);
          urls.current.add(url);
          setPhotos((prev) => [...prev, { key: crypto.randomUUID(), file, mediaKind: "image", working, thumb, url }]);
        }
      } catch (cause) {
        setProblems((p) => [...p, (cause as Error).message]);
      } finally {
        setOpening((n) => n - 1);
      }
    }
    companionReact("nod");
  }

  function remove(key: string) {
    setPhotos((list) => {
      const gone = list.find((p) => p.key === key);
      if (gone) {
        URL.revokeObjectURL(gone.url);
        urls.current.delete(gone.url);
        if (gone.videoUrl) {
          URL.revokeObjectURL(gone.videoUrl);
          urls.current.delete(gone.videoUrl);
        }
      }
      return list.filter((p) => p.key !== key);
    });
  }

  function makeCover(key: string) {
    setPhotos((list) => {
      const chosen = list.find((p) => p.key === key);
      return chosen ? [chosen, ...list.filter((p) => p.key !== key)] : list;
    });
    bornSoon(`[data-photo-key="${key}"]`);
  }

  const suggest = useCallback(
    async (auto: boolean, declined: string[]) => {
      const trimmed = note.trim();
      if (photos.length === 0 && !trimmed) {
        setNames((n) => ({ ...n, error: "Add a photo or a note first, so he has something to go on." }));
        return;
      }
      setNames((n) => ({ ...n, busy: true, error: null, declined }));
      companionHold("new-shoot:names", "think");
      const sent = photos.slice(0, NAME_PHOTOS);
      const who = mine ? "" : client.trim();
      let list: string[] = [];
      let why = "";
      try {
        const images = await Promise.all(
          sent.map(async (p) => base64Of(await resizeImage(p.thumb ?? p.working, NAME_EDGE, 0.7))),
        );
        const reply = await api<{ names: string[]; why: string; seen: string[][] }>(
          "/api/shoots/names",
          jsonRequest("POST", { photos: images, note: trimmed, client: who, declined, creatorId: savedCreator() }),
        );
        sent.forEach((p, i) => {
          if (reply.seen[i]) seenBy.current.set(p.key, reply.seen[i]);
        });
        list = reply.names;
        why = reply.why;
      } catch (cause) {
        // Unasked, a failure stays quiet; asked, he still offers something plain.
        if (auto) {
          setNames((n) => ({ ...n, busy: false, declined }));
          companionHold("new-shoot:names", null);
          return;
        }
        list = namesFromNote(trimmed, who, declined);
        why =
          cause instanceof ApiError && cause.status === 429
            ? "He's busy right now, so this one is from your note."
            : "He couldn't look at the photos just now, so this one is from your note.";
      }
      companionHold("new-shoot:names", null);
      // Unasked, and they've named it themselves meanwhile: keep it to himself.
      if (auto && nameNow.current.trim()) {
        setNames((n) => ({ ...n, busy: false }));
        return;
      }
      if (list.length === 0) {
        setNames((n) => ({ ...n, busy: false, list: [], error: "Nothing good came to mind. Try adding a short note." }));
        return;
      }
      setNames({ list, at: 0, why, busy: false, error: null, declined });
      companionReact("bounce");
      companionSay(`How about “${list[0]}”?`, 3200);
    },
    [photos, note, mine, client],
  );

  // Photos in and no name yet: once, a moment later, he offers one.
  useEffect(() => {
    // Not for the tour's sample: he names the sample himself, without asking the AI.
    if (autoAsked.current || sample || locked || name.trim() || photos.length === 0 || opening > 0) return;
    const timer = setTimeout(() => {
      autoAsked.current = true;
      void suggest(true, []);
    }, 1400);
    return () => clearTimeout(timer);
  }, [photos.length, opening, name, locked, suggest, sample]);

  function another() {
    const current = names.list[names.at];
    const declined = current ? [...names.declined, current] : names.declined;
    // Another from this set first; a new set only once they're used up.
    if (names.at < names.list.length - 1) setNames({ ...names, at: names.at + 1, declined });
    else void suggest(false, declined);
  }

  function chooseName(chosen: string) {
    setName(chosen);
    setNames((n) => ({ ...n, list: [], error: null }));
    bornSoon("[data-ns-name]");
    companionReact("nod");
  }

  function notNow() {
    const current = names.list[names.at];
    setNames((n) => ({ ...n, list: [], error: null, declined: current ? [...n.declined, current] : n.declined }));
  }

  function toggle(kind: OutputKind) {
    if (!canMake(kind)) {
      const needs = planForOutput(kind);
      if (needs !== "free") askUpgrade({ plan: needs, message: "Blog posts and TikTok scripts come with Creator." });
      return;
    }
    setMake((list) => (list.includes(kind) ? list.filter((k) => k !== kind) : OUTPUT_KINDS.filter((k) => k === kind || list.includes(k))));
    pickedMake.current = true;
    setFromAsk(null);
    setError(null);
  }

  async function write() {
    if (busy) return;
    if (sample) return writeSample();
    const who = client.trim();
    const text = note.trim();
    const problem =
      photos.length === 0
        ? "Add at least one photo."
        : opening > 0
          ? "Wait a moment: some photos are still opening."
          : make.filter(canMake).length === 0
            ? "Pick at least one thing to make."
            : !mine && !who
              ? "Who's the client?"
              : !text && mine
                ? "Tell him a little about what happened at the shoot, so he has something to write from."
                : past && !pastWhen
                  ? "Say when the shoot was, so the post looks back to then."
                  : null;
    if (problem && !made.current) {
      if (!mine && !who) setMore(true);
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    setWarnings([]);
    companionHold("new-shoot:write", "think");
    const kept: string[] = [];
    try {
      if (!made.current) {
        setProgress({ what: "Making the shoot", done: 0, of: photos.length });
        // Left blank: the name he suggested from the photos and note (shown above the box), else the day.
        const chosen = name.trim() || names.list[names.at] || dayName();
        const { project } = await api<{ project: Project }>(
          "/api/projects",
          jsonRequest("POST", {
            name: chosen,
            creatorId: savedCreator(),
            client: mine ? "" : who,
            ...(!mine && theirVoice ? { clientVoice: true } : {}),
            make: make.filter(canMake),
            ...(gallery ? { gallery: { url: gallery.url, title: gallery.title } } : {}),
            ...(past && pastWhen ? { throwbackWhen: pastWhen } : {}),
            note: text
              ? spoken && spoken.text === text
                ? { text, source: "voice", transcription: spoken.transcription }
                : { text, source: "manual" }
              : undefined,
          }),
        );
        made.current = { project, added: new Map() };
        // One of this month's shoots is used: the counts elsewhere read it again.
        planChanged();
        setIsMade(true);
      }
      const shoot = made.current;
      for (const [index, photo] of photos.entries()) {
        if (shoot.added.has(photo.key)) continue;
        setProgress({ what: "Adding your media", done: index, of: photos.length });
        const form = new FormData();
        form.append("photo", photo.working, photo.mediaKind === "video" ? `${photo.file.name}.jpg` : photo.file.name);
        if (photo.thumb) form.append("thumb", photo.thumb, "thumb.jpg");
        if (photo.mediaKind === "video") form.append("mediaKind", "video");
        if (photo.durationSeconds) form.append("durationSeconds", String(photo.durationSeconds));
        const before = new Set(shoot.project.photos.map((p) => p.id));
        const { project } = await api<{ project: Project }>(`/api/projects/${shoot.project.id}/photos`, {
          method: "POST",
          body: form,
        });
        shoot.project = project;
        const added = project.photos.find((p) => !before.has(p.id));
        if (!added) continue;
        shoot.added.set(photo.key, added.id);
        try {
          shoot.project = (await keepOriginal(project.id, added.id, photo.file)).project;
          if (photo.mediaKind === "video") {
            setProgress({ what: "Processing video & transcript", done: index, of: photos.length });
            shoot.project = await api<{ project: Project }>(
              `/api/projects/${project.id}/videos/process`,
              jsonRequest("POST", { photoId: added.id }),
            )
              .then((r) => r.project)
              .catch(() => shoot.project);
            // Starts the copy every browser can play now, so it's ready by the
            // time the previews open (the server keeps going if this page moves on).
            void requestPlayable(shoot.project, added.id);
          }
        } catch (cause) {
          // The photo/poster is in; only its untouched original is missing.
          kept.push(originalProblem(photo.file, cause));
        }
      }
      setProgress({ what: "Opening your shoot", done: photos.length, of: photos.length });
      // What he saw while naming it goes with the photos; the rest he looks at on the shoot's page.
      const seen = photos
        .map((p) => ({ id: shoot.added.get(p.key), seen: seenBy.current.get(p.key) }))
        .filter((p): p is { id: string; seen: string[] } => !!p.id && !!p.seen);
      if (seen.length) {
        await api(`/api/projects/${shoot.project.id}`, jsonRequest("PATCH", { photos: seen })).catch(() => undefined);
      }
      if (seen.length < shoot.added.size) {
        void api(`/api/projects/${shoot.project.id}/seen`, { method: "POST" }).catch(() => undefined);
      }
      companionHold("new-shoot:write", null);
      if (kept.length) {
        // Said before leaving, so it isn't lost: the shoot is ready all the same.
        setWarnings(kept);
        setBusy(false);
        setProgress(null);
        return;
      }
      router.push(`/projects/${shoot.project.id}?write=1`, { transitionTypes: FORWARD });
    } catch (cause) {
      companionHold("new-shoot:write", null);
      companionReact("sad");
      setError(
        made.current
          ? `${(cause as Error).message} Your shoot is made; press Try again to finish adding the photos.`
          : (cause as Error).message,
      );
      setBusy(false);
      setProgress(null);
    }
  }

  const onDrop = (event: DragEvent) => {
    if (![...event.dataTransfer.types].includes("Files")) return;
    event.preventDefault();
    setOver(false);
    void add(event.dataTransfer.files);
  };
  const onDragOver = (event: DragEvent) => {
    if (![...event.dataTransfer.types].includes("Files")) return;
    // Always taken, so a photo dropped while locked doesn't open in the tab instead.
    event.preventDefault();
    if (!locked) setOver(true);
  };

  const suggestion = names.list[names.at];
  const others = names.list.filter((_, i) => i !== names.at);
  const count = make.filter(canMake).length;

  const onVoiceCommand = (text: string): boolean => {
    const clean = text.trim().replace(/[.!?]+$/, "");
    const lower = clean.toLowerCase();
    if (/^(?:add|choose|upload|pick)\s+videos?$/i.test(lower)) {
      openFilePicker(videoPicker.current);
      return true;
    }
    if (/^(?:add|choose|upload|pick)\s+(?:photos?|media|files?)$/i.test(lower)) {
      openFilePicker(picker.current);
      return true;
    }
    const nameMatch = /^(?:name(?: it)?|call it|title(?: it)?)\s+(.+)$/i.exec(clean);
    if (nameMatch?.[1]) {
      setName(nameMatch[1].trim().slice(0, 120));
      return true;
    }
    const noteMatch = /^(?:note|add note|say)\s+(.+)$/i.exec(clean);
    if (noteMatch?.[1]) {
      const words = noteMatch[1].trim();
      setNote((prev) => (prev.trim() ? `${prev.trim()} ${words}` : words));
      return true;
    }
    if (/^(?:suggest(?: a)? name|another name)$/i.test(lower)) {
      if (suggestion) another();
      else void suggest(false, names.declined);
      return true;
    }
    if (/^(?:use it|use that|pick that)$/i.test(lower) && suggestion) {
      chooseName(suggestion);
      return true;
    }
    if (/^(?:write|write the drafts?|create shoot|submit|go)$/i.test(lower)) {
      void write();
      return true;
    }
    return false;
  };

  useEffect(() => {
    const els = [picker.current, videoPicker.current].filter((el): el is HTMLInputElement => el !== null);
    const onCancel = () => window.dispatchEvent(new CustomEvent(RESUME_VOICE_EVENT));
    for (const el of els) el.addEventListener("cancel", onCancel);
    return () => {
      for (const el of els) el.removeEventListener("cancel", onCancel);
    };
  }, []);

  return (
    <div onDrop={onDrop} onDragOver={onDragOver} onDragLeave={() => setOver(false)}>
      <VoiceCommands
        provider={provider}
        disabled={locked}
        placeholder='Say: "add photos", "name it Beach Sunset", "write"'
        onCommand={onVoiceCommand}
      />
      {/* Right after the tour's "Make my first shoot": a hint at each step. */}
      <FirstShootHints />
      <h1 className="text-4xl font-bold leading-[0.95] text-stone-900 sm:text-5xl">New shoot</h1>
      <p className="mt-3 text-stone-600">
        Add photos, tell him what happened, and he writes the drafts. Nothing posts until you approve.
      </p>
      {shootsLeft !== null && plan && (
        <p className="mt-2 text-sm text-stone-600">
          {shootsLeft === 0 ? (
            <>
              That&apos;s all {plan.shootsLimit} shoots for this month on {PLANS[plan.plan].name}.{" "}
              <button
                type="button"
                className="font-medium text-stone-900 underline underline-offset-2"
                onClick={() =>
                  askUpgrade({
                    plan: plan.plan === "free" ? "creator" : "studio",
                    message: plan.plan === "free" ? "Creator gives you 30 shoots a month." : "Studio gives you unlimited shoots.",
                  })
                }
              >
                See what&apos;s next
              </button>
            </>
          ) : (
            `${shootsLeft} of ${plan.shootsLimit} shoots left this month on ${PLANS[plan.plan].name}.`
          )}
        </p>
      )}

      {/* One calm column, as in the Dec 9 preview: photos, what happened, what to write, more options, Write. */}
      <div className="mt-6 grid max-w-xl gap-7">
        <section aria-labelledby="ns-photos" data-guide="new-photos" className="space-y-3">
          <h2 id="ns-photos" className={photos.length ? "flex items-baseline justify-between gap-2 text-base font-semibold text-stone-900" : "sr-only"}>
            <span>Photos &amp; videos</span>
            {photos.length > 0 && (
              <span className="font-mono fs-11 font-normal uppercase tracking-[0.06em] text-stone-500">
                {photos.length} of {MAX_PHOTOS} · first is the cover
              </span>
            )}
          </h2>
          <input
            ref={picker}
            type="file"
            accept={`${PHOTO_ACCEPT},${VIDEO_ACCEPT}`}
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(event) => {
              const chosen = Array.from(event.target.files ?? []);
              void snapshotFiles(chosen).then(add).finally(() => {
                if (picker.current) picker.current.value = "";
                window.dispatchEvent(new CustomEvent(RESUME_VOICE_EVENT));
              });
            }}
          />
          <input
            ref={videoPicker}
            type="file"
            accept={VIDEO_ACCEPT}
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(event) => {
              const chosen = Array.from(event.target.files ?? []);
              void add(chosen).finally(() => {
                if (videoPicker.current) videoPicker.current.value = "";
                window.dispatchEvent(new CustomEvent(RESUME_VOICE_EVENT));
              });
            }}
          />
          <button
            type="button"
            disabled={locked || photos.length >= MAX_PHOTOS}
            data-file-picker
            onClick={() => openFilePicker(picker.current)}
            className={`flex w-full flex-col items-center gap-1 rounded-[18px] border-2 border-dashed bg-surface px-4 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
              photos.length ? "py-4" : "py-7"
            } ${over ? "border-violet-600 bg-violet-50" : "border-stone-300 hover:border-stone-400"}`}
          >
            <b className="font-semibold text-stone-900">
              {unzipping
                ? "Opening your ZIP…"
                : opening > 0
                  ? `Opening ${opening} ${opening === 1 ? "file" : "files"}…`
                  : photos.length >= MAX_PHOTOS
                    ? "That's the most a shoot holds"
                    : photos.length
                      ? "Add more"
                      : "Add photos or videos"}
            </b>
            {!photos.length && (
              <>
                <span className="text-sm text-stone-600">Tap to choose, or drop them here.</span>
                {/* Looks like a button; the whole box is the one button. */}
                <span aria-hidden className={`${buttonClass("primary")} pointer-events-none mt-3`}>
                  Choose
                </span>
              </>
            )}
          </button>
          {/* Other ways in, as two quiet links: a client gallery, or a shoot from a while ago (lib/throwback.ts). */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-0.5 fs-13">
            <GalleryStart
              disabled={locked}
              gallery={gallery}
              onGallery={(found) => {
                setGallery(found);
                // The gallery's title names the shoot, unless it has a name already.
                if (found?.title && !nameNow.current.trim()) {
                  setName(found.title);
                  bornSoon("[data-ns-name]");
                }
              }}
              onZip={(chosen) => void add(chosen)}
            />
            {!past && (
              <button
                type="button"
                disabled={locked}
                onClick={() => setPast(true)}
                className="min-h-10 font-medium text-stone-900 underline underline-offset-2 disabled:opacity-60"
              >
                An older shoot
              </button>
            )}
          </div>
          {/* Unfolds in place, so the note box below slides down instead of jumping. */}
          <Collapsible open={past}>
            <div className="space-y-1 rounded-xl border border-stone-200 px-4 py-3">
              <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm font-semibold text-stone-900">
                <input type="checkbox" checked={past} disabled={locked} onChange={(e) => setPast(e.target.checked)} className="h-4 w-4 accent-[var(--ink)]" />
                It&apos;s a past shoot, shared as a throwback
              </label>
              <div className="cc-rise flex flex-wrap items-center gap-2.5 pb-1">
                <label htmlFor="ns-past-when" className="text-sm text-stone-700">
                  When was it?
                </label>
                <input
                  id="ns-past-when"
                  type="month"
                  value={pastWhen}
                  disabled={locked}
                  // Only read while open: a date during prerendering stops the build.
                  max={past ? new Date().toISOString().slice(0, 7) : undefined}
                  min="1990-01"
                  placeholder="YYYY-MM"
                  pattern="[0-9]{4}-[0-9]{2}"
                  aria-describedby="ns-past-hint"
                  onChange={(e) => setPastWhen(e.target.value)}
                  className={`${inputClass} !w-auto`}
                />
                <span id="ns-past-hint" className="w-full text-sm text-stone-600">The post will look back to then, never read as if it happened this week.</span>
              </div>
            </div>
          </Collapsible>
          {zipNotes.length > 0 && (
            <div role="status" className="cc-rise space-y-1 rounded-md bg-stone-100 px-3 py-2 text-sm text-stone-800">
              {zipNotes.map((n, i) => (
                <p key={i} className="m-0">
                  {n}
                </p>
              ))}
            </div>
          )}
          {problems.length > 0 && (
            <ul role="alert" className="cc-rise space-y-1 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-950">
              {problems.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          )}
          {photos.length > 0 && (
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {photos.map((photo, index) => (
                <li key={photo.key} data-photo-key={photo.key} className="cc-rise group relative">
                  {photo.mediaKind === "video" && photo.videoUrl && playingVideos[photo.key] ? (
                    <video
                      src={photo.videoUrl}
                      poster={photo.url}
                      controls
                      autoPlay
                      playsInline
                      onError={() => setPlayingVideos((prev) => ({ ...prev, [photo.key]: false }))}
                      className={`aspect-square w-full rounded-lg bg-black object-cover ${index === 0 ? "ring-2 ring-[var(--peri)] ring-offset-2 ring-offset-[var(--ground)]" : ""}`}
                    />
                  ) : (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element -- a local preview made in this browser */}
                      <img
                        src={photo.url}
                        alt={`${photo.mediaKind === "video" ? "Video" : "Photo"} ${index + 1}${index === 0 ? ", the cover" : ""}: ${photo.file.name}`}
                        className={`aspect-square w-full rounded-lg object-cover ${index === 0 ? "ring-2 ring-[var(--peri)] ring-offset-2 ring-offset-[var(--ground)]" : ""}`}
                      />
                      {photo.mediaKind === "video" && (
                        <>
                          <span className="pointer-events-none absolute left-1 top-1 rounded bg-black/70 px-1.5 py-0.5 fs-10 font-semibold uppercase tracking-wider text-white">
                            Video{photo.durationSeconds ? ` · ${photo.durationSeconds}s` : ""}
                          </span>
                          {photo.videoUrl && (
                            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                              <button
                                type="button"
                                aria-label={`Play video ${index + 1}: ${photo.file.name}`}
                                onClick={() => setPlayingVideos((prev) => ({ ...prev, [photo.key]: true }))}
                                className="pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full bg-black/65 text-white shadow ring-2 ring-white/80 hover:bg-black/80"
                              >
                                <PlayIcon className="h-[18px] w-[18px]" />
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </>
                  )}
                  {index === 0 ? (
                    <span className="absolute bottom-1 left-1 rounded-md bg-black/65 px-1.5 py-0.5 fs-11 font-medium text-white">
                      Cover
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => makeCover(photo.key)}
                      aria-label={`Make photo ${index + 1} the cover`}
                      className="absolute bottom-1 left-1 rounded-md bg-black/40 px-1.5 py-0.5 fs-11 font-medium text-white opacity-100 hover:bg-black/80 disabled:hidden sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
                    >
                      {/* Only the first photo is the cover; the others offer to become it. */}
                      Make cover
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => remove(photo.key)}
                    aria-label={`Remove photo ${index + 1}`}
                    className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-full bg-black/65 text-base leading-none text-white hover:bg-black/80 disabled:hidden"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="ns-about" data-guide="new-about" className="space-y-7">
          <div className="grid gap-1.5">
            <label id="ns-about" htmlFor="ns-note" className="text-base font-semibold text-stone-900">
              What happened at the shoot? {!mine && <span className="text-sm font-normal text-stone-600">(optional)</span>}
            </label>
            {/* Your tab sits in the box's corner: tap it and say it (VoiceNote compact). */}
            <div className="relative min-w-0">
              <GrowingTextarea
                id="ns-note"
                required={mine}
                aria-required={mine}
                className={`${inputClass} min-h-24 ${locked ? "" : "!pl-14"}`}
                value={note}
                maxLength={4000}
                disabled={locked}
                placeholder="Tap your tab and tell me, or type a line or two."
                onChange={(event) => {
                  setNote(event.target.value);
                  setError(null);
                }}
              />
              {!locked && (
                <VoiceNote
                  compact
                  button="Say what happened"
                  provider={provider}
                  disabled={locked}
                  cues={[]}
                  intro="Talk like you're telling a friend about the shoot."
                  onSave={async (words, transcription) => {
                    const before = note.trim();
                    const next = before ? `${before} ${words}` : words;
                    setNote(next);
                    // Only a note that's all spoken is kept as spoken.
                    setSpoken(before ? null : { text: next.trim(), transcription });
                  }}
                />
              )}
            </div>
          </div>

          <div data-guide="new-make" className="grid gap-1.5">
            <span id="ns-make" className="text-base font-semibold text-stone-900">
              What should he write?
              <span className="sr-only"> Pick one or more.</span>
            </span>
            <div role="group" aria-labelledby="ns-make" className="flex flex-wrap gap-2">
              {MAKE.map((m) => {
                const open = canMake(m.kind);
                const on = open && make.includes(m.kind);
                return (
                  <button
                    key={m.kind}
                    type="button"
                    disabled={locked}
                    aria-pressed={on}
                    title={open ? m.hint : `${m.hint}. Comes with ${PLANS[planForOutput(m.kind)].name}.`}
                    onClick={() => toggle(m.kind)}
                    className={`min-h-9 rounded-full border px-3.5 text-sm font-medium transition-colors ${
                      on
                        ? "border-transparent bg-[var(--peri)] text-[var(--on-peri)]"
                        : "border-stone-300 text-stone-700 hover:bg-stone-100"
                    }`}
                  >
                    {m.label}
                    {!open && (
                      <span className="ml-1.5 rounded-full bg-stone-100 px-1.5 py-0.5 fs-11 font-semibold text-stone-600">
                        {PLANS[planForOutput(m.kind)].name}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {fromAsk && (
              <p key={fromAsk} className="cc-appear m-0 fs-13 text-[var(--ink-muted)]">
                As you asked: “{fromAsk}.” Tap to change it for this shoot.
              </p>
            )}
          </div>

          {/* The name and who it's for, folded: a name is suggested on its own, and most shoots are your own work. */}
          <div data-guide="new-more">
            <button
              type="button"
              aria-expanded={more}
              aria-controls="ns-more"
              onClick={() => setMore((open) => !open)}
              className="flex min-h-11 w-full items-center justify-between gap-3 text-left"
            >
              <b className="shrink-0 text-base font-semibold text-stone-900">More options</b>
              <span className="ml-auto min-w-0 truncate text-sm text-stone-600">
                {name.trim() || (mine ? "Name, who it's for" : client.trim() ? `For ${client.trim()}` : "For a client")}
              </span>
              <span className={`inline-grid transition-transform duration-500 ${more ? "rotate-180" : ""}`} style={{ transitionTimingFunction: "var(--ease-move)" }}>
                <ChevronDownIcon className="h-5 w-5 text-stone-600" />
              </span>
            </button>
            <Collapsible open={more}>
              <div id="ns-more" className="space-y-5 pb-1 pt-3">
              <div className="grid gap-1.5">
                <label htmlFor="ns-name" className="text-sm font-medium text-stone-800">
                  What do you call it? <span className="font-normal text-stone-600">(optional)</span>
                </label>
                <div className="min-w-0 space-y-2">
                  <div className="flex gap-2">
                    <input
                      id="ns-name"
                      data-ns-name=""
                      className={inputClass}
                      value={name}
                      maxLength={120}
                      disabled={locked}
                      placeholder="Type a name, or let him suggest one"
                      onChange={(event) => setName(event.target.value)}
                    />
                    <Button
                      className="shrink-0"
                      disabled={locked || names.busy}
                      onClick={() => (suggestion ? another() : void suggest(false, names.declined))}
                    >
                      {names.busy ? "Thinking…" : suggestion ? "Another" : "Suggest a name"}
                    </Button>
                  </div>
                  {names.busy && (
                    <p role="status" className="cc-rise text-sm text-stone-600">
                      Looking at your photos and note…
                    </p>
                  )}
                  {!names.busy && names.error && (
                    <p role="status" className="cc-rise text-sm text-stone-600">
                      {names.error}
                    </p>
                  )}
                  {!names.busy && suggestion && !locked && (
                    <div role="status" className="cc-rise space-y-2 rounded-xl bg-stone-100 px-3 py-2.5">
                      <p className="text-sm text-stone-900">
                        <span className="mr-2 font-mono fs-11 uppercase tracking-[0.06em] text-stone-500">He suggests</span>
                        <b className="font-semibold">{suggestion}</b>
                      </p>
                      {names.why && <p className="text-xs text-stone-600">{names.why}</p>}
                      <div className="cc-actions">
                        {/* Other names first, on the left; Use it last, on the right, like every other confirm. */}
                        {others.length > 0 && (
                          <span className="mr-auto flex flex-wrap gap-2">
                            {others.map((o) => (
                              <button
                                key={o}
                                type="button"
                                onClick={() => chooseName(o)}
                                className="min-h-7 rounded-full border border-stone-300 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-surface"
                              >
                                {o}
                              </button>
                            ))}
                          </span>
                        )}
                        <Button variant="quiet" onClick={notNow}>
                          Not now
                        </Button>
                        <Button variant="primary" onClick={() => chooseName(suggestion)}>
                          Use it
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <div className="grid gap-1.5" data-guide="new-whose">
                <span id="ns-for" className="text-sm font-medium text-stone-800">
                  Who&apos;s it for?
                </span>
                <div className="min-w-0 space-y-2">
                  <fieldset disabled={locked} className="min-w-0">
                    <Seg
                      label="Who's it for?"
                      value={mine ? "mine" : "client"}
                      options={[
                        ["mine", "My own work"],
                        ["client", "A client"],
                      ]}
                      onChange={(v) => {
                        setMine(v === "mine");
                        setError(null);
                        if (v === "client") setTimeout(() => document.getElementById("ns-client")?.focus(), 30);
                      }}
                    />
                  </fieldset>
                  {!mine && (
                    <label htmlFor="ns-client" className="block text-sm font-medium text-stone-800">
                      Client&apos;s name <Req />
                    </label>
                  )}
                  {!mine && (
                    <input
                      id="ns-client"
                      required
                      aria-required="true"
                      className={`${inputClass} cc-rise`}
                      value={client}
                      maxLength={80}
                      disabled={locked}
                      placeholder="Like Maya & Sam, or Juniper Coffee"
                      onChange={(event) => setClient(event.target.value)}
                    />
                  )}
                  {!mine && (
                    <fieldset disabled={locked} className="min-w-0">
                      <Seg
                        label="Whose voice"
                        small
                        value={theirVoice ? "theirs" : "yours"}
                        options={[
                          ["yours", "In your voice"],
                          ["theirs", plan && !PLANS[plan.plan].features.has("clientVoices") ? "In their voice · Studio" : "In their voice"],
                        ]}
                        onChange={(v) => {
                          if (v === "theirs" && plan && !PLANS[plan.plan].features.has("clientVoices")) {
                            askUpgrade({ plan: "studio", message: "Writing in a client's own voice, for their accounts, comes with Studio." });
                            return;
                          }
                          setTheirVoice(v === "theirs");
                        }}
                      />
                    </fieldset>
                  )}
                  {!mine && (
                    <p className="text-xs text-stone-500">
                      {theirVoice
                        ? `He writes as ${client.trim() || "the client"}, for their own accounts, in a voice he learns just for them. Teach it on Teach me.`
                        : "He writes as you, and names the client naturally."}
                    </p>
                  )}
                </div>
              </div>
              </div>
            </Collapsible>
          </div>

          {error && (
            <p role="alert" className="cc-rise rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
              {error}
            </p>
          )}
          {warnings.length > 0 && (
            <div role="alert" className="cc-rise space-y-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
              <ul className="space-y-1">
                {warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
              <p>Your shoot is ready all the same.</p>
            </div>
          )}

          {progress ? (
            <div role="status" aria-live="polite" className="space-y-2">
              <p className="text-sm font-medium text-stone-800">
                {progress.what}
                {progress.what === "Adding your media" || progress.what === "Processing video & transcript"
                  ? ` (${progress.done + 1} of ${progress.of})`
                  : ""}
                …
              </p>
              <div className="h-1.5 overflow-hidden rounded-full bg-stone-200">
                <div
                  className="h-full rounded-full bg-[var(--peri)] transition-[width] duration-300"
                  style={{ width: `${Math.round(((progress.done + 0.5) / Math.max(1, progress.of)) * 100)}%` }}
                />
              </div>
            </div>
          ) : warnings.length > 0 && made.current ? (
            <Button
              variant="primary"
              onClick={() => made.current && router.push(`/projects/${made.current.project.id}?write=1`, { transitionTypes: FORWARD })}
            >
              Open the shoot
            </Button>
          ) : (
            // One wide button, as in the Dec 9 preview (the back arrow at the top leaves without writing).
            <Button variant="primary" size="lg" className="w-full !min-h-[52px]" data-guide="new-write" disabled={busy || opening > 0} onClick={() => void write()}>
              {isMade ? "Try again" : count > 1 ? `Write ${count} drafts` : "Write the draft"}
            </Button>
          )}
        </section>
      </div>
    </div>
  );
}

/** The asterisk on a field that must be filled in. Screen readers hear "required". */
function Req() {
  return (
    <span className="font-semibold text-red-700">
      <span aria-hidden="true">*</span>
      <span className="sr-only">(required)</span>
    </span>
  );
}
