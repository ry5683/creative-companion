"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { matchProject, parseAction } from "@/lib/commands";
import { type VoiceSignal } from "./VoiceBar";
import { VoiceCommands } from "./VoiceContext";
import { closeTop, pressButton, scrollPage, typeInto } from "@/lib/pressButton";
import { ViewTransition, startTransition, useEffect, useRef, useState, type FormEvent } from "react";
import { api, jsonRequest } from "@/lib/client";
import type { Creator, Project, ProjectSummary } from "@/lib/types";
import { PhotoStackIcon } from "./icons";
import { StatusDot } from "./sections";
import { Button, Hint, LinkButton, inputClass } from "./ui";
import { FORWARD } from "./PageMotion";

const STAGE: Record<ProjectSummary["stage"], { dot: "none" | "review" | "approved"; text: (p: ProjectSummary) => string }> = {
  start: { dot: "none", text: (p) => (p.photoCount === 0 ? "Waiting for photos" : "Posts not written yet") },
  drafts: { dot: "review", text: () => "Posts ready to check" },
  done: { dot: "approved", text: () => "All approved" },
};

const CREATOR_KEY = "cc-creator";

interface TranscriptionState {
  settings: { transcription: "auto" | "local" | "cloud" };
  transcription: {
    active: "whisper" | "elevenlabs" | "mock";
    localReady: boolean;
    cloudReady: boolean;
    cloudAllowed: boolean;
  };
  testingTools: boolean;
  hosted?: boolean;
}

const ACTIVE_LABEL = {
  whisper: "on this Mac (Whisper)",
  elevenlabs: "in the cloud (ElevenLabs)",
  mock: "with the placeholder transcriber",
};

function savedCreator(): string {
  try {
    return window.localStorage.getItem(CREATOR_KEY) || "studio";
  } catch {
    return "studio";
  }
}

export function ProjectList() {
  const router = useRouter();
  const [creators, setCreators] = useState<Creator[]>([]);
  const [creatorId, setCreatorId] = useState("studio");
  const [newCreator, setNewCreator] = useState("");
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [transcription, setTranscription] = useState<TranscriptionState | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Arriving from the top bar's New shoot (/#new-shoot): the cursor goes in the name.
  useEffect(() => {
    if (window.location.hash === "#new-shoot") document.getElementById("project-name")?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    let cancelled = false;
    api<{ creators: Creator[] }>("/api/creators")
      .then((result) => {
        if (cancelled) return;
        setCreators(result.creators);
        const saved = savedCreator();
        setCreatorId(result.creators.some((c) => c.id === saved) ? saved : "studio");
      })
      .catch(() => undefined);
    api<TranscriptionState>("/api/settings")
      .then((result) => !cancelled && setTranscription(result))
      .catch(() => undefined);
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then((result) => {
        if (!cancelled) setProjects(result.projects);
      })
      .catch((cause: Error) => {
        if (!cancelled) setError(cause.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { project } = await api<{ project: Project }>("/api/projects", jsonRequest("POST", { name, creatorId }));
      router.push(`/projects/${project.id}`, { transitionTypes: FORWARD });
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  }

  // The home page by voice: "new shoot, Maya and Jordan", "open Maya and Jordan".
  // Shown as colour in the voice bar, not text (the words go to screen readers).
  const [signal, setSignal] = useState<VoiceSignal | null>(null);
  const signalKey = useRef(0);
  const setHeard = (line: string, tone: VoiceSignal["tone"]) => {
    signalKey.current += 1;
    const key = signalKey.current;
    setSignal({ key, tone, label: line, onDismiss: () => setSignal((s) => (s?.key === key ? null : s)) });
    if (tone !== "working") setTimeout(() => setSignal((s) => (s?.key === key ? null : s)), tone === "miss" ? 5000 : 2600);
  };
  async function onCommand(text: string) {
    const action = parseAction(text, "home");
    if (!action) {
      const pressed = pressButton(text, document, "whole");
      if (pressed.ok) return setHeard(`Pressed ${pressed.label}.`, "ok");
    }
    if (action?.type === "scroll") {
      scrollPage(action.to);
      return setHeard("Scrolled.", "ok");
    }
    if (action?.type === "close") {
      closeTop();
      return setHeard("Closed.", "ok");
    }
    if (action?.type === "type") {
      return typeInto(action.text) ? setHeard("Typed.", "ok") : setHeard("Click into a box first, then say “type” and the words.", "miss");
    }
    if (!action) return setHeard("Didn't catch that. Try “new shoot, …” or “open …”.", "miss");
    if (action.type === "press") {
      const pressed = pressButton(action.label);
      return setHeard(pressed.ok ? `Pressed ${pressed.label}.` : "I couldn't press that.", pressed.ok ? "ok" : "miss");
    }
    if (action.type === "new") {
      if (!action.name) return setHeard("Say the shoot's name too: “new shoot, Maya and Jordan”.", "miss");
      setHeard(`Starting “${action.name}”…`, "working");
      try {
        const { project } = await api<{ project: Project }>("/api/projects", jsonRequest("POST", { name: action.name, creatorId }));
        router.push(`/projects/${project.id}`, { transitionTypes: FORWARD });
      } catch (cause) {
        setHeard((cause as Error).message, "miss");
      }
      return;
    }
    if (action.type === "open") {
      const match = matchProject(action.name, projects ?? []);
      if (!match) return setHeard(`No shoot called “${action.name}”.`, "miss");
      setHeard(`Opening “${match.name}”…`, "working");
      router.push(`/projects/${match.id}`, { transitionTypes: FORWARD });
      return;
    }
    if (action.type === "feedback") {
      try {
        await api("/api/feedback", jsonRequest("POST", { message: action.text, page: "/" }));
        setHeard("Sent. Thank you.", "ok");
      } catch (cause) {
        setHeard((cause as Error).message, "miss");
      }
    }
  }

  function choose(id: string) {
    setCreatorId(id);
    try {
      window.localStorage.setItem(CREATOR_KEY, id);
    } catch {
      // The choice still applies until the page is reloaded.
    }
  }

  async function addCreator(event: FormEvent) {
    event.preventDefault();
    if (!newCreator.trim()) return;
    try {
      const { creator } = await api<{ creator: Creator }>("/api/creators", jsonRequest("POST", { name: newCreator, fictional: true }));
      setCreators((list) => [...list, creator]);
      setNewCreator("");
      choose(creator.id);
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  async function removeProject(project: ProjectSummary) {
    const ok = window.confirm(
      `Delete "${project.name}"? Its photos, drafts and notes are deleted, and so is everything the companion learned from this shoot. This cannot be undone.`,
    );
    if (!ok) return;
    setError(null);
    try {
      await api(`/api/projects/${project.id}`, { method: "DELETE" });
      // The deleted shoot fades out and the list closes up behind it.
      startTransition(() => setProjects((list) => list?.filter((p) => p.id !== project.id) ?? list));
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  async function removeCreator() {
    if (!creator || creator.id === "studio") return;
    const ok = window.confirm(
      `Delete the creator "${creator.name}"? Their brand voice, writing samples and learned preferences are deleted. This cannot be undone.`,
    );
    if (!ok) return;
    setError(null);
    try {
      await api(`/api/creators/${encodeURIComponent(creator.id)}`, { method: "DELETE" });
      setCreators((list) => list.filter((c) => c.id !== creator.id));
      choose("studio");
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  async function chooseTranscription(value: string) {
    try {
      setTranscription(await api<TranscriptionState>("/api/settings", jsonRequest("PATCH", { transcription: value })));
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  const creator = creators.find((c) => c.id === creatorId);
  // Hidden until the server says testing tools are on, so they never flash up for testers.
  const testingTools = transcription?.testingTools ?? false;
  const cloudAllowed = transcription?.transcription.cloudAllowed ?? false;
  const shown = projects?.filter((p) => p.creatorId === creatorId) ?? null;

  const studioLinks = (
    <section className="cc-panel rounded-[18px] p-4 sm:p-5">
      <h2 className="text-base font-semibold text-stone-900">Make drafts sound like you</h2>
      <p className="mt-1 text-sm text-stone-600">
        Optional. Show the companion how you write, and see what it has picked up from your feedback.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {(testingTools || creators.length > 1) && (
          <>
            <label htmlFor="creator" className="text-sm font-medium text-stone-800">
              Working as
            </label>
            <select
              id="creator"
              className="min-h-11 rounded-md border border-stone-300 bg-surface px-2 text-sm sm:min-h-9"
              value={creatorId}
              onChange={(event) => choose(event.target.value)}
            >
              {creators.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.fictional ? " (fictional)" : ""}
                </option>
              ))}
            </select>
          </>
        )}
        <LinkButton href={`/studio?creator=${creatorId}`} transitionTypes={FORWARD}>Brand voice</LinkButton>
        <LinkButton href={`/learning?creator=${creatorId}`} transitionTypes={FORWARD}>What I&apos;ve learned</LinkButton>
        {testingTools && creatorId !== "studio" && (
          <Button variant="quiet" onClick={() => void removeCreator()}>
            Delete this creator
          </Button>
        )}
      </div>
      {testingTools && (
        <p className="cc-rise mt-2 text-xs text-stone-500">
          Each creator has their own brand voice and learned preferences; nothing is shared between creators.
          {creator?.fictional && " This is an invented profile for testing: results with it are provisional."}
        </p>
      )}
      {testingTools && (
        <form onSubmit={addCreator} className="cc-rise mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            className={inputClass}
            aria-label="New fictional creator name"
            placeholder="Add a fictional creator for testing, e.g. Juniper & Vale Studio"
            value={newCreator}
            maxLength={80}
            onChange={(event) => setNewCreator(event.target.value)}
          />
          <Button type="submit" disabled={!newCreator.trim()} className="shrink-0">
            Add fictional creator
          </Button>
        </form>
      )}
    </section>
  );

  return (
    <div className="space-y-6 sm:space-y-8">
      <form id="new-shoot" onSubmit={create} data-guide="new-shoot" className="glass scroll-mt-24 rounded-2xl p-4 sm:p-5">
        <label htmlFor="project-name" className="mb-1 block text-base font-semibold text-stone-900">
          New shoot
        </label>
        <p className="mb-3 text-sm text-stone-600">Name it after the client or event, so you can find it later.</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="project-name"
            className={inputClass}
            placeholder="For example: Maya and Jordan, October 2026"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
          />
          <Button type="submit" variant="primary" disabled={!name.trim() || busy} className="shrink-0">
            {busy ? "Creating…" : "Start"}
          </Button>
        </div>
      </form>

      {error && (
        <p role="alert" className="cc-rise rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          {error}
        </p>
      )}

      <div>
        {shown === null && !error && <Hint>Loading…</Hint>}
        {shown?.length === 0 && (
          <div className="cc-loaded">
            <Hint>No shoots yet. Start one above.</Hint>
          </div>
        )}
        <ul className="space-y-2">
          {shown?.map((project) => (
            <ViewTransition key={project.id} enter="cc-item" exit="cc-item" default="none">
            <li className="cc-loaded cc-panel flex items-center gap-1 rounded-[18px] p-2">
              <Link
                href={`/projects/${project.id}`}
                transitionTypes={FORWARD}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1 hover:bg-stone-100"
              >
                {project.coverPhotoId ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/projects/${project.id}/photos/${project.coverPhotoId}?size=thumb`}
                    alt=""
                    decoding="async"
                    className="h-14 w-14 shrink-0 rounded-xs object-cover"
                  />
                ) : (
                  <span className="cc-rise flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-surface text-stone-400 ring-1 ring-black/5">
                    <PhotoStackIcon className="h-6 w-6" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-stone-900">{project.name}</span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-sm text-stone-600">
                    <StatusDot status={STAGE[project.stage].dot} />
                    {STAGE[project.stage].text(project)}
                  </span>
                  {project.connected && (
                    <span className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700">
                      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-violet-600" />
                      Connected to Lightroom
                    </span>
                  )}
                </span>
              </Link>
              <Button variant="quiet" aria-label={`Delete ${project.name}`} onClick={() => void removeProject(project)}>
                Delete
              </Button>
            </li>
            </ViewTransition>
          ))}
        </ul>
      </div>

      {studioLinks}

      {transcription && !transcription.hosted && (
        <section className="cc-rise cc-panel rounded-[18px] p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="transcription" className="text-sm font-medium text-stone-800">
              Voice notes are transcribed
            </label>
            <select
              id="transcription"
              className="rounded-md border border-stone-300 bg-surface px-2 py-1.5 text-sm"
              value={transcription.settings.transcription}
              onChange={(event) => void chooseTranscription(event.target.value)}
            >
              <option value="auto">{cloudAllowed ? "on this Mac when it can, otherwise in the cloud" : "on this Mac"}</option>
              <option value="local" disabled={!transcription.transcription.localReady}>
                on this Mac only (private){transcription.transcription.localReady ? "" : " – not installed"}
              </option>
              {cloudAllowed && (
                <option value="cloud" disabled={!transcription.transcription.cloudReady}>
                  in the cloud only (more accurate){transcription.transcription.cloudReady ? "" : " – no key"}
                </option>
              )}
            </select>
          </div>
          <p className="mt-2 text-xs text-stone-500">
            Right now: {ACTIVE_LABEL[transcription.transcription.active]}.{" "}
            {transcription.transcription.active === "whisper"
              ? "Recordings never leave this Mac. Check names in the transcript carefully: on-device transcription misses more of them."
              : transcription.transcription.active === "elevenlabs"
                ? "Recordings are sent to ElevenLabs, which keeps deleted data in backups for up to 30 days."
                : ""}
            {transcription.transcription.active === "mock" &&
              "Voice notes will only return placeholder text until transcription is set up. You can type your notes instead."}
            {!transcription.transcription.localReady && " To transcribe on this Mac, run npm run tester:setup and restart the app."}
          </p>
        </section>
      )}

      <VoiceCommands
        provider={transcription ? transcription.transcription.active : null}
        disabled={busy}
        placeholder="Say or type: new shoot, Maya and Jordan"
        signal={signal}
        onCommand={(text) => {
          // Only the home page's own commands here; scrolling and buttons are app-wide.
          const action = parseAction(text, "home");
          if (!action || !["new", "open", "feedback"].includes(action.type)) return false;
          void onCommand(text);
          return true;
        }}
      />
    </div>
  );
}
