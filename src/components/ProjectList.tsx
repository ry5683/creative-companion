"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { matchProject, parseAction } from "@/lib/commands";
import { type VoiceSignal } from "./VoiceBar";
import { VoiceCommands } from "./VoiceContext";
import { closeTop, pressButton, scrollPage, typeInto } from "@/lib/pressButton";
import { ViewTransition, startTransition, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, jsonRequest } from "@/lib/client";
import type { Creator, DraftState, ProjectSummary } from "@/lib/types";
import type { ShootGroups } from "@/lib/shootGroups";
import { DeleteIcon, FolderIcon, PhotoStackIcon, PlusIcon } from "./icons";
import { Menu, type MenuItem } from "./brand";
import { StatusDot } from "./sections";
import { Button, Hint, LinkButton, inputClass } from "./ui";
import { ConfirmDialog } from "./ConfirmDialog";
import { SHOOTS_CHANGED } from "./NavTabs";
import { FORWARD } from "./PageMotion";
import { reduceMotion } from "@/lib/access";
import type { TranscriptionState } from "./TranscriptionSetting";

/**
 * The shoots on Shoots (components/ShootsView.tsx): "review" lists the ones
 * with posts waiting for you, "all" every shoot sorted into your own groups
 * (lib/shootGroups.ts). Each row's ··· menu moves it to a group or deletes
 * it. With testing tools on, "all" also has a picker to switch between
 * creator profiles. Which transcriber voice notes use is in Settings, App
 * (TranscriptionSetting below).
 */

const STAGE: Record<ProjectSummary["stage"], { dot: "none" | "review" | "approved"; text: (p: ProjectSummary) => string }> = {
  start: { dot: "none", text: (p) => (p.photoCount === 0 ? "Waiting for photos" : "Posts not written yet") },
  drafts: { dot: "review", text: () => "Posts ready to check" },
  done: { dot: "approved", text: () => "All approved" },
};

const CREATOR_KEY = "cc-creator";

function savedCreator(): string {
  try {
    return window.localStorage.getItem(CREATOR_KEY) || "studio";
  } catch {
    return "studio";
  }
}

export function ProjectList({ show }: { show: "review" | "all" }) {
  const [creators, setCreators] = useState<Creator[]>([]);
  const [creatorId, setCreatorId] = useState("studio");
  const [newCreator, setNewCreator] = useState("");
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [testingTools, setTestingTools] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [groups, setGroups] = useState<ShootGroups>({ groups: [], of: {} });
  /** The New group form: open, and the shoot to move into the group once it's made (from a shoot's Group picker). */
  const [making, setMaking] = useState<{ shoot: string | null } | null>(null);
  /** What the confirm dialog is asking about: deleting a shoot, or removing a group. */
  const [ask, setAsk] = useState<{ shoot: ProjectSummary } | { group: { id: string; name: string; count: number } } | null>(null);

  /** Bumped when a shoot changes anywhere (the other list on Shoots, a review), so this list reads them again. */
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    const bump = () => setChanges((n) => n + 1);
    window.addEventListener(SHOOTS_CHANGED, bump);
    return () => window.removeEventListener(SHOOTS_CHANGED, bump);
  }, []);
  useEffect(() => {
    if (changes === 0) return;
    let cancelled = false;
    Promise.all([api<ShootGroups>("/api/shoots/groups"), api<{ projects: ProjectSummary[] }>("/api/projects")])
      .then(([g, { projects }]) => {
        if (cancelled) return;
        startTransition(() => {
          setGroups(g);
          setProjects(projects);
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [changes]);

  useEffect(() => {
    let cancelled = false;
    api<ShootGroups>("/api/shoots/groups")
      .then((result) => !cancelled && setGroups(result))
      .catch(() => undefined);
    api<{ creators: Creator[] }>("/api/creators")
      .then((result) => {
        if (cancelled) return;
        setCreators(result.creators);
        const saved = savedCreator();
        setCreatorId(result.creators.some((c) => c.id === saved) ? saved : "studio");
      })
      .catch(() => undefined);
    api<TranscriptionState>("/api/settings")
      .then((result) => !cancelled && setTestingTools(result.testingTools))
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

  /** Deletes a shoot once the dialog's Delete is pressed. A failure is shown in the dialog. */
  async function removeProject(project: ProjectSummary) {
    await api(`/api/projects/${project.id}`, { method: "DELETE" });
    setAsk(null);
    // The deleted shoot fades out and the list closes up behind it.
    startTransition(() => setProjects((list) => list?.filter((p) => p.id !== project.id) ?? list));
    window.dispatchEvent(new Event(SHOOTS_CHANGED));
  }

  /** One change to the groups (see lib/shootGroups.ts); the reply is all of them as they are now. */
  async function changeGroups(body: Record<string, unknown>): Promise<boolean> {
    setError(null);
    try {
      const next = await api<ShootGroups>("/api/shoots/groups", jsonRequest("POST", body));
      startTransition(() => setGroups(next));
      // The other list on Shoots follows.
      window.dispatchEvent(new Event(SHOOTS_CHANGED));
      return true;
    } catch (cause) {
      setError((cause as Error).message);
      return false;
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

  // Home's group links (/shoots#group-…) arrive before the list exists: scroll to the group once it's drawn.
  const scrolled = useRef(false);
  const listReady = projects !== null && groups.groups.length > 0;
  useEffect(() => {
    if (!listReady || scrolled.current) return;
    scrolled.current = true;
    const id = window.location.hash.slice(1);
    const group = id.startsWith("group-") ? document.getElementById(id) : null;
    if (!group) return;
    group.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" });
    group.setAttribute("data-flash", "");
    const done = setTimeout(() => group.removeAttribute("data-flash"), 1600);
    return () => clearTimeout(done);
  }, [listReady]);

  const creator = creators.find((c) => c.id === creatorId);
  // Testing tools stay hidden until the server says they're on, so they never flash up for testers.
  const mine = projects?.filter((p) => p.creatorId === creatorId) ?? null;
  const shown = show === "review" ? (mine?.filter((p) => p.stage === "drafts") ?? null) : mine;

  const studioLinks = (
    <section className="cc-panel rounded-[18px] p-4 sm:p-5">
      <h2 className="text-base font-semibold text-stone-900">Creators (testing)</h2>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {(testingTools || creators.length > 1) && (
          <>
            <label htmlFor="creator" className="text-sm font-medium text-stone-800">
              Working as
            </label>
            <select
              id="creator"
              className="min-h-11 max-w-full rounded-md border border-[var(--field-edge)] bg-surface px-2 text-sm sm:min-h-9"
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
        <LinkButton href={`/learning?creator=${creatorId}`} transitionTypes={FORWARD}>Teach me</LinkButton>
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

  /** A shoot's ··· menu: move it to a group (or out of one), start a new group with it, or delete it. */
  const shootMenu = (project: ProjectSummary): MenuItem[] => {
    const now = groups.of[project.id] ?? "";
    return [
      ...groups.groups
        .filter((g) => g.id !== now)
        .map((g) => ({ label: `Move to ${g.name}`, icon: <FolderIcon />, onSelect: () => void changeGroups({ action: "move", shoot: project.id, to: g.id }) })),
      ...(now && groups.groups.some((g) => g.id === now)
        ? [{ label: "Take out of its group", icon: <FolderIcon />, onSelect: () => void changeGroups({ action: "move", shoot: project.id, to: null }) }]
        : []),
      { label: "New group with this shoot", icon: <PlusIcon />, onSelect: () => setMaking({ shoot: project.id }) },
      { label: "Delete shoot", icon: <DeleteIcon />, danger: true, separated: true, onSelect: () => setAsk({ shoot: project }) },
    ];
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      {error && (
        <p role="alert" className="cc-rise rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          {error}
        </p>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        {show === "all" && shown && shown.length > 0 && (
          <div className="grid justify-items-start gap-3">
            <p className="cc-hint m-0 max-w-[34rem]">
              {groups.groups.length === 0
                ? "Sort your shoots into groups, like Weddings or Portraits, so your work isn't one long list."
                : "Move a shoot with its ··· menu. Removing a group never deletes its shoots."}
            </p>
            {!making && (
              <Button onClick={() => setMaking({ shoot: null })} data-guide="new-group">
                <PlusIcon />
                New group
              </Button>
            )}
          </div>
        )}
        {making && (
          <NewGroupForm
            forShoot={making.shoot ? (shown?.find((p) => p.id === making.shoot)?.name ?? null) : null}
            onCancel={() => setMaking(null)}
            onCreate={async (name) => {
              const ok = await changeGroups({ action: "add", name, shoots: making.shoot ? [making.shoot] : [] });
              if (ok) setMaking(null);
            }}
          />
        )}
        {shown === null && !error && <Hint>Loading…</Hint>}
        {shown?.length === 0 && (
          <div className="cc-loaded">
            <Hint>
              {show === "review" && mine && mine.length > 0
                ? "Nothing is waiting for your review. Every post that's written is approved."
                : "No shoots yet. Start one with New shoot."}
            </Hint>
          </div>
        )}
        {shown && shown.length > 0 && (
          <GroupedShoots
            shoots={shown}
            // To review is one short list; All is sorted into your groups.
            groups={show === "review" ? { groups: [], of: groups.of } : groups}
            onRename={(id, name) => changeGroups({ action: "rename", id, name })}
            onRemoveGroup={(id, name, count) => setAsk({ group: { id, name, count } })}
            row={(project) => (
              <ViewTransition key={project.id} enter="cc-item" exit="cc-item" default="none">
                <li className="cc-loaded cc-panel flex flex-wrap items-center gap-1 rounded-[18px] p-2 pr-1">
                  <ShootLink project={project} />
                  <Menu label={`More for ${project.name}`} items={shootMenu(project)} />
                  <ShootPosts project={project} />
                </li>
              </ViewTransition>
            )}
          />
        )}
      </div>

      {show === "all" && (testingTools || creators.length > 1) && studioLinks}

      <ConfirmDialog
        open={ask !== null}
        title={
          ask && "shoot" in ask
            ? `Delete “${ask.shoot.name}”?`
            : ask
              ? `Remove the group “${ask.group.name}”?`
              : ""
        }
        confirmLabel={ask && "group" in ask ? "Remove group" : "Delete shoot"}
        busyLabel={ask && "group" in ask ? "Removing…" : "Deleting…"}
        cancelLabel="Keep it"
        onConfirm={async () => {
          if (!ask) return;
          if ("shoot" in ask) return removeProject(ask.shoot);
          if (await changeGroups({ action: "remove", id: ask.group.id })) setAsk(null);
        }}
        onClose={() => setAsk(null)}
      >
        <p className="m-0">
          {ask && "group" in ask
            ? ask.group.count === 0
              ? "The group is empty, so nothing else changes."
              : `${ask.group.count === 1 ? "Its shoot stays" : `Its ${ask.group.count} shoots stay`}, under Not in a group. No shoot is deleted.`
            : "Its photos, posts and notes go away for good, along with anything I learned from this shoot. This can't be undone."}
        </p>
      </ConfirmDialog>

      {/* Once on the page: the two lists on Shoots share it. */}
      {show === "all" && <ShootCommands projects={projects} />}
    </div>
  );
}

/**
 * Shoots by voice, on Home and Your shoots: "new shoot, Maya and Jordan",
 * "open Maya and Jordan". Shown as color in the voice bar, not text (the
 * words go to screen readers).
 */
export function ShootCommands({ projects }: { projects: ProjectSummary[] | null }) {
  const router = useRouter();
  const [provider, setProvider] = useState<TranscriptionState["transcription"]["active"] | null>(null);
  useEffect(() => {
    let live = true;
    api<TranscriptionState>("/api/settings")
      .then((result) => live && setProvider(result.transcription.active))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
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
      // The rest (photos, what to make, a note) is on New shoot, with the name filled in.
      setHeard(action.name ? `Starting “${action.name}”…` : "Starting a new shoot…", "working");
      router.push(action.name ? `/new?name=${encodeURIComponent(action.name)}` : "/new", { transitionTypes: FORWARD });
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

  return (
    <>
        <VoiceCommands
          provider={provider}
          disabled={false}
          placeholder="Say or type: new shoot, Maya and Jordan"
          signal={signal}
          onCommand={(text) => {
            // Only the home page's own commands here; scrolling and buttons are app-wide.
            const action = parseAction(text, "home");
            if (!action || !["new", "open", "feedback"].includes(action.type)) return false;
            // "Open settings" isn't a shoot: only a shoot's name is taken here, the rest goes app-wide.
            if (action.type === "open" && !matchProject(action.name, projects ?? [])) return false;
            void onCommand(text);
            return true;
          }}
        />
    </>
  );
}

const POST_NAME: Record<DraftState["kind"], string> = { carousel: "Social post", blog: "Blog post", reel: "TikTok" };
const POST_STATE: Record<DraftState["state"], string> = { approved: "approved", check: "to check", write: "to write" };

/**
 * The posts inside a shoot, listed under it: Group, then Shoot, then its
 * posts. Each opens the shoot at that post.
 */
function ShootPosts({ project }: { project: ProjectSummary }) {
  const drafts = project.drafts ?? [];
  if (drafts.length === 0) return null;
  return (
    <ul className="cc-shoot-posts" aria-label={`Posts in ${project.name}`}>
      {drafts.map((d) => (
        <li key={d.kind}>
          <Link href={`/projects/${project.id}?post=${d.kind}`} transitionTypes={FORWARD} data-state={d.state}>
            <i aria-hidden />
            {POST_NAME[d.kind]}
            <span>{POST_STATE[d.state]}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}


/** A shoot's cover, name and stage, opening the shoot. */
function ShootLink({ project }: { project: ProjectSummary }) {
  return (
    <Link
      href={`/projects/${project.id}`}
      transitionTypes={FORWARD}
      className="flex min-w-0 flex-1 basis-[14rem] items-center gap-3 rounded-xl p-1 hover:bg-stone-100"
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
  );
}

/**
 * The shoots, one folding section per group in the order the groups were
 * made, then the ones in no group. With no groups yet, just the list.
 */
function GroupedShoots({
  shoots,
  groups,
  row,
  onRename,
  onRemoveGroup,
}: {
  shoots: ProjectSummary[];
  groups: ShootGroups;
  row: (project: ProjectSummary) => ReactNode;
  onRename: (id: string, name: string) => Promise<boolean>;
  onRemoveGroup: (id: string, name: string, count: number) => void;
}) {
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  if (groups.groups.length === 0) return <ul className="space-y-2">{shoots.map(row)}</ul>;
  const known = new Set(groups.groups.map((g) => g.id));
  const loose = shoots.filter((p) => !known.has(groups.of[p.id] ?? ""));
  return (
    <div className="grid gap-3">
      {groups.groups.map((group) => {
        const inside = shoots.filter((p) => groups.of[p.id] === group.id);
        return (
          <details key={group.id} id={`group-${group.id}`} open className="cc-group scroll-mt-24">
            <summary>
              <span className="min-w-0 flex-1 truncate">{group.name}</span>
              <span className="cc-mono !fs-11">{inside.length}</span>
            </summary>
            <div className="mt-2 grid gap-2">
              {inside.length === 0 ? (
                <p className="cc-hint m-0 px-1">Empty for now. Pick “{group.name}” in a shoot&apos;s Group menu to put it here.</p>
              ) : (
                <ul className="space-y-2">{inside.map(row)}</ul>
              )}
              {renaming?.id === group.id ? (
                <form
                  className="flex flex-wrap items-center gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const name = renaming.name.trim();
                    if (!name || name === group.name) return setRenaming(null);
                    void onRename(group.id, name).then((ok) => ok && setRenaming(null));
                  }}
                >
                  <input
                    className={`${inputClass} min-w-0 flex-1 basis-[12rem]`}
                    aria-label={`New name for ${group.name}`}
                    value={renaming.name}
                    maxLength={60}
                    autoFocus
                    onChange={(event) => setRenaming({ id: group.id, name: event.target.value })}
                    onKeyDown={(event) => event.key === "Escape" && setRenaming(null)}
                  />
                  <Button variant="quiet" onClick={() => setRenaming(null)}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" disabled={!renaming.name.trim()}>
                    Save name
                  </Button>
                </form>
              ) : (
              <span className="flex flex-wrap gap-1">
                <button type="button" className="cc-b cc-b-ghost cc-b-sm" onClick={() => setRenaming({ id: group.id, name: group.name })}>
                  Rename
                </button>
                <button type="button" className="cc-b cc-b-ghost cc-b-sm" onClick={() => onRemoveGroup(group.id, group.name, inside.length)}>
                  Remove group
                </button>
              </span>
              )}
            </div>
          </details>
        );
      })}
      {loose.length > 0 && (
        <details id="group-none" open className="cc-group scroll-mt-24">
          <summary>
            <span className="min-w-0 flex-1 truncate">Not in a group</span>
            <span className="cc-mono !fs-11">{loose.length}</span>
          </summary>
          <ul className="mt-2 space-y-2">{loose.map(row)}</ul>
        </details>
      )}
    </div>
  );
}

/** Names a new group. With `forShoot`, that shoot moves into it. */
function NewGroupForm({
  forShoot,
  onCreate,
  onCancel,
}: {
  forShoot: string | null;
  onCreate: (name: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await onCreate(name.trim());
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="cc-rise cc-panel grid gap-2 rounded-[18px] p-4" aria-label="New group">
      <label htmlFor="new-group-name" className="text-sm font-semibold text-[var(--ink)]">
        {forShoot ? `New group for “${forShoot}”` : "Name your new group"}
      </label>
      <input
        id="new-group-name"
        className={inputClass}
        placeholder="Weddings, Portraits, Client work…"
        value={name}
        maxLength={60}
        autoFocus
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => event.key === "Escape" && onCancel()}
      />
      <span className="flex flex-wrap gap-2">
        <Button variant="quiet" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={!name.trim() || busy}>
          {busy ? "Making it…" : forShoot ? "Make group and move" : "Make group"}
        </Button>
      </span>
    </form>
  );
}
