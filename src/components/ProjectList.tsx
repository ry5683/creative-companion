"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api, jsonRequest } from "@/lib/client";
import type { Creator, Project, ProjectSummary } from "@/lib/types";
import { Button, Hint, inputClass } from "./ui";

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
      router.push(`/projects/${project.id}`);
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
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
      `Delete "${project.name}"? Its photos, drafts and notes are deleted, and so is everything the companion learned from this wedding. This cannot be undone.`,
    );
    if (!ok) return;
    setError(null);
    try {
      await api(`/api/projects/${project.id}`, { method: "DELETE" });
      setProjects((list) => list?.filter((p) => p.id !== project.id) ?? list);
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

  return (
    <div className="space-y-8">
      <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="creator" className="text-sm font-medium text-stone-800">
            Working as
          </label>
          {(testingTools || creators.length > 1) && (
          <select
            id="creator"
            className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm"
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
          )}
          <Link href={`/studio?creator=${creatorId}`} className="text-sm font-medium text-stone-800 underline">
            Brand voice
          </Link>
          <Link href={`/learning?creator=${creatorId}`} className="text-sm font-medium text-stone-800 underline">
            What it has learned
          </Link>
          {testingTools && creatorId !== "studio" && (
            <Button variant="quiet" onClick={() => void removeCreator()}>
              Delete this creator
            </Button>
          )}
        </div>
        {testingTools && (
        <p className="mt-2 text-xs text-stone-500">
          Each creator has their own brand voice and learned preferences; nothing is shared between creators.
          {creator?.fictional && " This is an invented profile for testing: results with it are provisional."}
        </p>
        )}
        {testingTools && (
        <form onSubmit={addCreator} className="mt-3 flex flex-col gap-2 sm:flex-row">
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

      {transcription?.hosted && (
        <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
          <p className="text-sm font-medium text-stone-800">Voice notes</p>
          <p className="mt-1 text-xs text-stone-500">
            {transcription.transcription.active === "elevenlabs"
              ? "Recordings are transcribed by ElevenLabs, a cloud service. The app asks ElevenLabs to delete each one straight away; copies can stay in its backups for up to 30 days. Keep each recording to about three minutes."
              : "Voice notes are not available right now. You can type your notes instead."}
          </p>
        </section>
      )}

      {transcription && !transcription.hosted && (
        <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="transcription" className="text-sm font-medium text-stone-800">
              Voice notes are transcribed
            </label>
            <select
              id="transcription"
              className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm"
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

      <form onSubmit={create} className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
        <label htmlFor="project-name" className="mb-2 block text-lg font-semibold text-stone-900">
          Start a wedding project
        </label>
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
            {busy ? "Creating…" : "Create project"}
          </Button>
        </div>
      </form>

      {error && (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          {error}
        </p>
      )}

      <div>
        <h2 className="mb-3 text-lg font-semibold text-stone-900">Your projects</h2>
        {shown === null && !error && <Hint>Loading projects…</Hint>}
        {shown?.length === 0 && <Hint>No projects for this creator yet. Create one above to begin.</Hint>}
        <ul className="space-y-2">
          {shown?.map((project) => (
            <li key={project.id} className="flex items-stretch gap-2">
              <Link
                href={`/projects/${project.id}`}
                className="flex flex-1 items-center justify-between rounded-lg border border-stone-200 bg-white px-4 py-3 hover:border-stone-400"
              >
                <span className="font-medium text-stone-900">{project.name}</span>
                <span className="text-sm text-stone-500">
                  {project.photoCount} {project.photoCount === 1 ? "photo" : "photos"} · updated{" "}
                  {new Date(project.updatedAt).toLocaleDateString()}
                </span>
              </Link>
              <Button variant="quiet" aria-label={`Delete ${project.name}`} onClick={() => void removeProject(project)}>
                Delete
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
