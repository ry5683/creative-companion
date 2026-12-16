"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { reduceMotion } from "@/lib/access";
import { api, jsonRequest } from "@/lib/client";
import { postsToWrite } from "@/lib/drafts";
import { writingNow } from "@/lib/exportReady";
import { leadFor, notQuiteChoice, ORDER, OWN_WORDS, SAY, type HomeView, type LeadAction, type LeadMode, type PieceState } from "@/lib/homeLead";
import { BACKGROUND_HEADER } from "@/lib/idle";
import { alsoWaiting, DOZE_AFTER_MS, hisAnswer, hisState, reelSeconds, shootForHome, storyLine, waitingWords } from "@/lib/newHome";
import { placesFor, placesWords, PLACES, type PlaceId } from "@/lib/places";
import { afterVoice, firstMake, HOME_SETUP_KEY, setupLead, type SetupAction, type SetupStep } from "@/lib/firstSetup";
import { usePlan } from "@/lib/planClient";
import { PLANS } from "@/lib/plans";
import { readSite } from "@/lib/site/store";
import { DIRECT_POSTING } from "@/lib/social/directPosting";
import type { Creator, DraftKind, OutputKind, PostFrame, Project, ProjectSummary } from "@/lib/types";
import { SHOOTS_CHANGED } from "../NavTabs";
import type { Patch } from "../Workspace";
import { Lead, type LeadButton } from "./Lead";
import { BlogPiece, Editable, full, PostPiece, ReelPiece, thumb } from "./Pieces";
import { PostYourself, type HandOffLead } from "./PostYourself";
import { FirstShoot } from "./FirstShoot";
import { WebsiteSheet, YourWordsSheet } from "./Setup";
import { OrderSheet, PlacesSheet, PostSheet, ShapeSheet } from "./Sheets";

/**
 * The new Home, led by Companion (Ryan, 15 Dec: "He leads, from one
 * spot"). First the story: its line and its three pieces. Then one piece at
 * a time, post, blog, Reel, each shown as it will look where it goes, with
 * Not quite or Approve in his strip. He moves on only when you press his
 * button. At the end: Post or download, and "I'll post it myself" walks
 * through each place step by step.
 *
 * It reads and saves through the same routes as the shoot page
 * (components/Workspace.tsx). His lines and buttons come from
 * lib/homeLead.ts, the look from new-home.css. Shown only when newHomeOn()
 * or for a browser that opened /new-look (see app/page.tsx).
 */

type Screen = HomeView | "handoff";
type SheetOpen = { is: "places"; kind: OutputKind } | { is: "order" } | { is: "shape" } | { is: "post" } | { is: "words" } | { is: "site" } | null;

const IDLE: LeadMode = { is: "idle" };
const PIECE_TITLE: Record<OutputKind, string> = { carousel: "Your post", blog: "Your blog", reel: "Your Reel" };
const PILL: Record<OutputKind, string> = { carousel: "Post", blog: "Your blog", reel: "Reel" };
const SHAPE_WORDS: Record<PostFrame, string> = { portrait: "Tall, 4:5", square: "Square", landscape: "Wide" };
const STAGE: Record<DraftKind | "seen", string> = { seen: "Looking at your photos", narrative: "Finding the story", carousel: "Writing the post", blog: "Writing the blog", reel: "Writing the Reel" };

export function NewHome() {
  const asked = useSearchParams().get("shoot");
  const router = useRouter();
  const [shoots, setShoots] = useState<ProjectSummary[] | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [creator, setCreator] = useState<Creator | null>(null);
  const [screen, setScreen] = useState<Screen>("story");
  const [modes, setModes] = useState<Record<OutputKind, LeadMode>>({ carousel: IDLE, blog: IDLE, reel: IDLE });
  const [last, setLast] = useState<Partial<Record<OutputKind, { choice: string; words?: string }>>>({});
  const [kept, setKeptRule] = useState<Partial<Record<OutputKind, boolean>>>({});
  const [words, setWords] = useState("");
  const [sheet, setSheet] = useState<SheetOpen>(null);
  const [busy, setBusy] = useState<DraftKind | "all" | null>(null);
  const [error, setError] = useState("");
  const [said, setSaid] = useState("");
  const [joy, setJoy] = useState(false);
  const [dozing, setDozing] = useState(false);
  const [poke, setPoke] = useState<{ line: string; key: number } | null>(null);
  const [handLead, setHandLead] = useState<HandOffLead | null>(null);
  const [stage, setStage] = useState<DraftKind | "seen" | null>(null);
  // Setup on Home (lib/firstSetup.ts): asked once, on the first shoot, until it's settled.
  const [setupOn, setSetupOn] = useState(false);
  const [step, setStep] = useState<SetupStep>({ is: "ask" });
  const [sampling, setSampling] = useState(false);
  const [told, setTold] = useState<{ words: string; how: "said" | "typed" } | null>(null);
  const plan = usePlan();
  const pokes = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLElement>(null);
  useAwake(setDozing);
  useLooking(root);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  // The shoot on screen stays once it's approved, when it no longer counts as waiting.
  const [keptShoot, setKeptShoot] = useState<string | null>(null);
  const current = shoots ? shootForHome(shoots, asked ?? keptShoot) : null;
  if (current && current.id !== keptShoot) setKeptShoot(current.id);
  const id = current?.id;

  const loadShoots = useCallback(() => {
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then(({ projects }) => live.current && setShoots(projects))
      .catch((e: Error) => live.current && (setShoots([]), setError(e.message)));
  }, []);
  useEffect(loadShoots, [loadShoots]);

  // Setup asks only someone who hasn't taught him anything yet, and only until they settle it.
  useEffect(() => {
    let done = true;
    try {
      done = localStorage.getItem(HOME_SETUP_KEY) !== null;
    } catch {
      // Storage off: never ask round in circles.
    }
    if (done) return;
    let on = true;
    api<{ offer: boolean }>("/api/quickstart", { headers: { [BACKGROUND_HEADER]: "1" } })
      .then((r) => on && setSetupOn(r.offer))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, []);
  const endSetup = useCallback((how: "done" | "skipped") => {
    setSetupOn(false);
    try {
      localStorage.setItem(HOME_SETUP_KEY, how);
    } catch {
      // Not kept: he may ask again next visit.
    }
  }, []);

  useEffect(() => {
    if (!id) return;
    let on = true;
    api<{ project: Project }>(`/api/projects/${id}`)
      .then(({ project: p }) => {
        if (!on) return;
        setProject(p);
        setScreen("story");
        setModes({ carousel: IDLE, blog: IDLE, reel: IDLE });
      })
      .catch((e: Error) => on && setError(e.message));
    api<{ creator: Creator }>(`/api/projects/${id}/learning`)
      .then((r) => on && setCreator(r.creator))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [id]);

  // While he writes a new export by himself, look again every few seconds.
  const writing = busy !== null || writingNow(project?.autoDraft);
  const waitingOnHim = !busy && writingNow(project?.autoDraft);
  useEffect(() => {
    if (!waitingOnHim || !id) return;
    const timer = setInterval(() => {
      api<{ project: Project }>(`/api/projects/${id}`, { headers: { [BACKGROUND_HEADER]: "1" } })
        .then(({ project: p }) => live.current && setProject(p))
        .catch(() => {});
    }, 4000);
    return () => clearInterval(timer);
  }, [waitingOnHim, id]);

  /** Changes the shoot on screen at once and saves it; a refused save puts the saved shoot back. */
  const change = useCallback(
    (patch: Patch | Record<string, unknown>, apply: (p: Project) => void) => {
      if (!id) return;
      setError("");
      setProject((p) => {
        if (!p) return p;
        const next = structuredClone(p);
        apply(next);
        return next;
      });
      api<{ project: Project }>(`/api/projects/${id}`, jsonRequest("PATCH", patch)).catch((e: Error) => {
        if (!live.current) return;
        setError(`That change wasn't saved. ${e.message}`);
        api<{ project: Project }>(`/api/projects/${id}`).then(({ project: p }) => live.current && setProject(p), () => {});
      });
    },
    [id],
  );

  const setMode = (kind: OutputKind, mode: LeadMode) => setModes((m) => ({ ...m, [kind]: mode }));

  /** Approve (or take it back with Change). He never moves on by himself. */
  const sign = useCallback(
    (kind: OutputKind, approved: boolean) => {
      if (!id || !project?.[kind]) return;
      setError("");
      const next = structuredClone(project);
      next[kind]!.approved = approved;
      setProject(next);
      setModes((m) => ({ ...m, [kind]: IDLE }));
      const left = ORDER.filter((k) => next[k] && !next[k]!.approved);
      setSaid(approved ? `${PIECE_TITLE[kind]} approved. ${left.length ? `${left.length} still to approve.` : "All approved."}` : `${PIECE_TITLE[kind]} open to change again.`);
      if (approved && left.length === 0) {
        setJoy(true);
        setTimeout(() => live.current && setJoy(false), 2500);
      }
      api<{ project: Project }>(`/api/projects/${id}`, jsonRequest("PATCH", { [kind]: { approved } }))
        .then(() => {
          window.dispatchEvent(new Event(SHOOTS_CHANGED));
          loadShoots();
          // What you changed before approving becomes a habit he follows next time.
          if (approved) void api(`/api/projects/${id}/edit-lesson`, jsonRequest("POST", { kind })).catch(() => {});
        })
        .catch((e: Error) => {
          if (!live.current) return;
          setError(`That wasn't saved. ${e.message}`);
          api<{ project: Project }>(`/api/projects/${id}`).then(({ project: p }) => live.current && setProject(p), () => {});
        });
    },
    [id, project, loadShoots],
  );

  /** Writes pieces with the AI, the story first when there isn't one. */
  const write = useCallback(
    async (kinds: OutputKind[], from?: Project, photosOnly = false) => {
      const start = from ?? project;
      if (!start) return;
      const pid = start.id;
      setError("");
      try {
        let p = start;
        const steps: DraftKind[] = p.narrative ? kinds : ["narrative", ...kinds];
        for (const kind of steps) {
          setBusy(kinds.length > 1 ? "all" : kind);
          setStage(kind);
          p = (await api<{ project: Project }>(`/api/projects/${pid}/generate`, jsonRequest("POST", { kind, ...(photosOnly ? { photosOnly } : {}) }))).project;
          if (!live.current) return;
          setProject(p);
        }
        loadShoots();
        window.dispatchEvent(new Event(SHOOTS_CHANGED));
      } catch (e) {
        if (live.current) setError((e as Error).message);
      } finally {
        if (live.current) {
          setBusy(null);
          setStage(null);
        }
      }
    },
    [project, loadShoots],
  );

  /** A shoot just made on Home: he reads the photos, then writes all of it, without a button. */
  const readAndWrite = useCallback(
    async (made: string) => {
      setStage("seen");
      setBusy("all");
      try {
        // One after the other: the shoot is saved whole, so two saves at once could undo each other.
        const p = await api<{ project: Project }>(`/api/projects/${made}/seen`, { method: "POST" })
          .catch(() => api<{ project: Project }>(`/api/projects/${made}`))
          .then((r) => r.project);
        if (!live.current) return;
        setProject(p);
        // Plainly, from the photos: setup then asks how you'd say it.
        await write(postsToWrite(p), p, true);
      } catch (e) {
        if (live.current) {
          setError((e as Error).message);
          setBusy(null);
          setStage(null);
        }
      }
    },
    [write],
  );

  /** Not quite: redo only this piece (lib/notQuite.ts). */
  const redo = async (kind: OutputKind, choice: string, own?: string) => {
    if (!id) return;
    setLast((l) => ({ ...l, [kind]: { choice, words: own } }));
    setKeptRule((k) => ({ ...k, [kind]: false }));
    setMode(kind, { is: "rewriting" });
    setSaid(`Redoing your ${SAY[kind]}.`);
    try {
      const { project: p } = await api<{ project: Project }>(`/api/projects/${id}/not-quite`, jsonRequest("POST", { kind, choice, words: own }));
      if (!live.current) return;
      setProject(p);
      const done = choice === OWN_WORDS ? "Redone in your words." : (notQuiteChoice(kind, choice)?.done ?? "Done.");
      setMode(kind, { is: "revised", done });
      setSaid(done);
    } catch (e) {
      if (live.current) setMode(kind, { is: "failed", message: (e as Error).message || "That didn't work." });
    }
  };
  const putBack = async (kind: OutputKind) => {
    if (!id) return;
    try {
      const { project: p } = await api<{ project: Project }>(`/api/projects/${id}/not-quite`, jsonRequest("POST", { kind, putBack: true }));
      if (!live.current) return;
      setProject(p);
      setMode(kind, IDLE);
      setSaid("Put back as it was.");
    } catch (e) {
      if (live.current) setMode(kind, { is: "failed", message: (e as Error).message });
    }
  };
  /** "Every time": the last Not quite becomes a rule for every shoot (saved in Your voice). */
  const keepAsRule = async (kind: OutputKind) => {
    const asked = last[kind];
    if (!id || !asked) return;
    const text = asked.choice === OWN_WORDS ? (asked.words ?? "") : (notQuiteChoice(kind, asked.choice)?.instruction ?? "");
    if (!text) return;
    setKeptRule((k) => ({ ...k, [kind]: true }));
    try {
      await api(`/api/projects/${id}/feedback`, jsonRequest("POST", { kind, component: "whole", verdict: "comment", text, scope: "creator", appliesTo: kind }));
      setSaid("Saved. I'll do that on every shoot.");
    } catch (e) {
      setKeptRule((k) => ({ ...k, [kind]: false }));
      setError((e as Error).message);
    }
  };

  const go = (next: Screen) => {
    setScreen(next);
    setSheet(null);
    main.current?.scrollTo?.({ top: 0 });
    window.scrollTo?.({ top: 0 });
  };

  const pieces: Record<OutputKind, PieceState> = {
    carousel: { written: !!project?.carousel, approved: !!project?.carousel?.approved },
    blog: { written: !!project?.blog, approved: !!project?.blog?.approved },
    reel: { written: !!project?.reel, approved: !!project?.reel?.approved },
  };
  const written = ORDER.filter((k) => pieces[k].written);
  const toApprove = written.filter((k) => !pieces[k].approved).length;
  const him = hisState({ writing: writing || step.is === "rewriting" || Object.values(modes).some((m) => m.is === "rewriting"), toSign: toApprove, justFinished: joy, dozing });
  const nextPiece = ORDER.find((k) => pieces[k].written && !pieces[k].approved);
  /** A tap on him: he wakes, hops, and says where things stand. */
  const pokeHim = () => {
    const n = pokes.current++;
    const line = hisAnswer({ state: him.state, toSign: toApprove, next: nextPiece ? SAY[nextPiece] : null, empty: !id, n });
    setDozing(false);
    setPoke({ line, key: n });
  };
  useEffect(() => {
    if (!poke) return;
    const timer = setTimeout(() => live.current && setPoke(null), 4200);
    return () => clearTimeout(timer);
  }, [poke]);

  const handle = (creator?.name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "") || "yourstudio";
  const loading = shoots === null || (!!id && project?.id !== id);
  const pieceKind = screen === "carousel" || screen === "blog" || screen === "reel" ? screen : null;

  // A shoot he's reading and writing for the first time keeps the reading screen until all of it is written.
  const reading = !!project && busy === "all" && stage !== null && ORDER.filter((k) => postsToWrite(project).includes(k)).some((k) => !project[k]);
  const siteNext = !!plan && PLANS[plan.plan].features.has("siteMatch") && !readSite().site;
  const asking = setupOn && !!project && !writing && screen === "story" && written.length > 0;

  /** No photos to hand: the sample shoot, already written, so setup can start on it. */
  async function trySample() {
    setSampling(true);
    setError("");
    try {
      const { project: p } = await api<{ project: Project }>("/api/projects/sample", jsonRequest("POST", { make: firstMake(plan?.plan ?? null) }));
      if (!live.current) return;
      setKeptShoot(p.id);
      loadShoots();
      window.dispatchEvent(new Event(SHOOTS_CHANGED));
    } catch (e) {
      if (live.current) setError((e as Error).message);
    } finally {
      if (live.current) setSampling(false);
    }
  }

  /** Setup's buttons (lib/firstSetup.ts). */
  function setupAct(a: SetupAction) {
    switch (a) {
      case "sayIt":
        setSheet({ is: "words" });
        return;
      case "notNow":
        // The plain version stays. The website is still worth asking; with nothing to ask, setup is over.
        if (siteNext) setStep({ is: "site" });
        else endSetup("skipped");
        return;
      case "likeMe":
        setStep(afterVoice(siteNext));
        if (!siteNext) setSaid("All set.");
        return;
      case "notQuite":
        void putBackAll();
        return;
      case "retry":
        if (told) void rewriteAll(told.words, told.how);
        return;
      case "addSite":
        setSheet({ is: "site" });
        return;
      case "noSite":
        setStep({ is: "done" });
        return;
      case "showPost":
        endSetup("done");
        go("carousel");
        return;
    }
  }
  async function rewriteAll(words: string, how: "said" | "typed") {
    if (!id) return;
    setSheet(null);
    setTold({ words, how });
    setStep({ is: "rewriting" });
    setSaid("Rewriting all three in your words.");
    try {
      const { project: p } = await api<{ project: Project }>(`/api/projects/${id}/your-words`, jsonRequest("POST", { words, how }));
      if (!live.current) return;
      setProject(p);
      setStep({ is: "result" });
      setSaid("Rewritten in your words.");
    } catch (e) {
      if (!live.current) return;
      api<{ project: Project }>(`/api/projects/${id}`).then(({ project: p }) => live.current && setProject(p), () => {});
      setStep({ is: "failed", message: (e as Error).message || "That didn't work." });
    }
  }
  async function putBackAll() {
    if (!id) return;
    try {
      const { project: p } = await api<{ project: Project }>(`/api/projects/${id}/your-words`, jsonRequest("POST", { putBack: true }));
      if (!live.current) return;
      setProject(p);
      setStep({ is: "putBack" });
      setSaid("Put back as it was.");
    } catch (e) {
      if (live.current) setStep({ is: "failed", message: (e as Error).message });
    }
  }

  // ---- what he says, and his buttons ----
  let leadLine = "";
  let buttons: LeadButton[] = [];
  let extra: ReactNode = null;
  let form: ReactNode = null;
  let stay = false;
  let glow: OutputKind | null = null;
  if (loading) {
    leadLine = error || "Opening your shoot.";
  } else if (!id || !project) {
    if (shoots?.length === 0) {
      leadLine = sampling ? "Bringing in the sample shoot." : "Show me a shoot, and I'll find the story in it. No photos to hand? Try mine.";
      if (!sampling) buttons = [{ key: "sample", label: "Try a sample shoot", onClick: () => void trySample() }];
    } else {
      leadLine = "Nothing is waiting. Bring in a shoot?";
      buttons = [{ key: "new", label: "Choose photos", primary: true, onClick: () => router.push("/new") }];
    }
  } else if (reading) {
    leadLine = stage === "seen" ? `Reading your ${project.photos.length} photos.` : stage === "narrative" ? "Here is the story I would tell…" : `${STAGE[stage ?? "narrative"]}. About a minute.`;
    stay = true;
  } else if (written.length === 0) {
    leadLine = writing ? "Writing your story. About a minute." : project.photos.length ? "Want me to write the story?" : "Add photos and I'll find the story.";
  } else if (asking) {
    const lead = setupLead(step);
    leadLine = lead.line;
    stay = lead.stay;
    buttons = lead.actions.map((a, i) => ({ key: `setup-${a.do}${i}`, label: a.label, primary: a.primary, onClick: () => setupAct(a.do) }));
  } else if (screen === "handoff" && handLead) {
    leadLine = handLead.line;
    buttons = handLead.buttons;
  } else {
    const view: HomeView = screen === "handoff" ? "done" : screen;
    const mode = pieceKind ? modes[pieceKind] : IDLE;
    const lead = leadFor(view, pieces, mode);
    leadLine = error && !pieceKind ? error : lead.line;
    stay = mode.is === "asking" || mode.is === "typing" || mode.is === "failed" || mode.is === "rewriting";
    const actOn = (a: LeadAction) => () => act(a);
    buttons = lead.actions.map((a, i) => ({
      key: `${a.do}${"id" in a ? a.id : ""}${i}`,
      label: a.label,
      primary: a.do === lead.primary,
      onClick: actOn(a),
    }));
    if (view === "story") glow = lead.actions.find((a) => a.do === "open")?.kind ?? null;
    const asked = pieceKind ? last[pieceKind] : undefined;
    const teachable = !!asked && (asked.choice === OWN_WORDS || !!notQuiteChoice(pieceKind!, asked.choice)?.instruction);
    if (pieceKind && mode.is === "revised" && teachable) {
      extra = kept[pieceKind] ? (
        <span className="nh-kept"> Saved for every shoot.</span>
      ) : (
        <button type="button" className="nh-link" onClick={() => void keepAsRule(pieceKind)}>
          Every time
        </button>
      );
    }
    if (pieceKind && mode.is === "typing") {
      form = (
        <form
          className="nh-own"
          onSubmit={(e) => {
            e.preventDefault();
            if (words.trim()) void redo(pieceKind, OWN_WORDS, words.trim());
          }}
        >
          <label className="nh-sr" htmlFor="nh-own">What should change</label>
          <input id="nh-own" autoFocus value={words} maxLength={600} placeholder={pieceKind === "reel" ? "Open on the kiss" : "Less about the venue"} onChange={(e) => setWords(e.target.value)} />
          <button type="button" className="nh-quiet" onClick={() => setMode(pieceKind, IDLE)}>Never mind</button>
          <button type="submit" className="nh-primary" disabled={!words.trim()}>Redo it</button>
        </form>
      );
    }
  }

  function act(a: LeadAction) {
    const kind = pieceKind;
    switch (a.do) {
      case "open":
        go(a.kind);
        return;
      case "write":
        void write([a.kind]);
        return;
      case "post":
        setSheet({ is: "post" });
        return;
    }
    if (!kind) return;
    switch (a.do) {
      case "notQuite":
        setMode(kind, { is: "asking" });
        return;
      case "neverMind":
        setMode(kind, IDLE);
        return;
      case "choice":
        if (a.id === OWN_WORDS) {
          setWords("");
          setMode(kind, { is: "typing" });
        } else void redo(kind, a.id);
        return;
      case "retry": {
        const l = last[kind];
        if (l) void redo(kind, l.choice, l.words);
        else setMode(kind, IDLE);
        return;
      }
      case "approve":
        sign(kind, true);
        return;
      case "change":
        sign(kind, false);
        return;
      case "putBack":
        void putBack(kind);
        return;
    }
  }

  // ---- the page ----
  let page: ReactNode;
  if (loading) {
    page = (
      <div className="nh-inner" data-plain>
        <p className="nh-lab" role="status">{error || "Opening your shoot"}</p>
      </div>
    );
  } else if (!id || !project) {
    page =
      shoots?.length === 0 ? (
        <FirstShoot
          onSample={() => void trySample()}
          onMade={(made, sample) => {
            setKeptShoot(made);
            if (!sample) void readAndWrite(made);
            loadShoots();
            window.dispatchEvent(new Event(SHOOTS_CHANGED));
          }}
        />
      ) : (
        <Nothing shoots={shoots ?? []} error={error} />
      );
  } else if (written.length === 0 || reading) {
    page = <NotWritten project={project} writing={writing} stage={stage ? STAGE[stage] : null} error={error} onWrite={() => void write(postsToWrite(project))} />;
  } else if (screen === "handoff") {
    page = <PostYourself project={project} onLead={setHandLead} onHome={() => go("story")} />;
  } else if (pieceKind) {
    page = (
      <PieceScreen
        kind={pieceKind}
        project={project}
        pieces={pieces}
        handle={handle}
        siteName={creator?.name?.trim() || "Your Studio"}
        change={change}
        busy={busy}
        mode={modes[pieceKind]}
        error={error}
        onGo={go}
        onSheet={setSheet}
        onWrite={(k) => void write([k])}
      />
    );
  } else {
    page = <StoryScreen project={project} pieces={pieces} glow={glow} asked={asking && (step.is === "ask" || step.is === "putBack" || step.is === "rewriting" || step.is === "result")} shoots={shoots ?? []} error={error} change={change} onGo={go} />;
  }

  const pickedPlaces = (kind: OutputKind) => placesFor(project?.places, kind);
  const allWhere = project
    ? [...new Set(ORDER.filter((k) => pieces[k].approved).flatMap((k) => pickedPlaces(k).map((p) => PLACES[k].find((x) => x.id === p)!.name)))]
    : [];

  return (
    <div className="nh" data-cc-plain ref={root} data-screen={pieceKind ? "piece" : screen}>
      <nav className="nh-rail" aria-label="Main">
        <div className="nh-brand">
          <span className="nh-mark" aria-hidden>
            <i />
            <i />
          </span>
          Creative Companion
        </div>
        <Link href="/" className="nh-railitem" aria-current="page">Home</Link>
        <Link href="/shoots" className="nh-railitem">Shoots</Link>
        <Link href="/new" className="nh-railitem nh-railnew">New shoot</Link>
        <Link href="/you" className="nh-railitem">Your voice</Link>
      </nav>
      <div className="nh-work">
        <Lead
          face={{ state: him.state, poked: poke?.key, count: toApprove, onPoke: pokeHim }}
          line={poke?.line ?? leadLine}
          extra={poke ? null : extra}
          buttons={buttons}
          form={form}
          stay={stay || !!poke}
        />
        <main className="nh-main" ref={main}>
          {page}
        </main>
      </div>
      <nav className="nh-nav" aria-label="Main">
        <Link href="/" aria-current="page">Home</Link>
        <Link href="/shoots">Shoots</Link>
        <Link href="/new">New shoot</Link>
        <Link href="/you">Your voice</Link>
      </nav>
      <p className="nh-sr" role="status">{said}</p>
      {project && sheet?.is === "places" && (
        <PlacesSheet
          kind={sheet.kind}
          picked={pickedPlaces(sheet.kind)}
          onClose={() => setSheet(null)}
          onSave={(ids: PlaceId[]) => {
            const kind = sheet.kind;
            change({ places: { [kind]: ids } }, (p) => void (p.places = { ...(p.places ?? {}), [kind]: ids }));
            setSheet(null);
            setSaid(`${PIECE_TITLE[kind]} goes to ${placesWords(kind, ids)}.`);
          }}
        />
      )}
      {project?.carousel && sheet?.is === "order" && (
        <OrderSheet
          project={project}
          onClose={() => setSheet(null)}
          onSave={(order) => {
            const slides = project.carousel!.slides;
            const byPhoto = new Map(slides.map((s) => [s.photoId, s]));
            const next = [...order.map((pid) => byPhoto.get(pid)!), ...slides.filter((s) => !s.photoId || !order.includes(s.photoId))];
            if (next.some((s, i) => s !== slides[i])) change({ carousel: { slides: next.map((s) => ({ photoId: s.photoId, caption: s.caption })) } }, (p) => void ((p.carousel!.slides = next), (p.carousel!.approved = false)));
            setSheet(null);
          }}
        />
      )}
      {project?.carousel && sheet?.is === "shape" && (
        <ShapeSheet
          project={project}
          onClose={() => setSheet(null)}
          onSave={(frame) => {
            if (frame !== (project.carousel!.frame ?? "portrait")) change({ carousel: { frame } }, (p) => void ((p.carousel!.frame = frame), (p.carousel!.approved = false)));
            setSheet(null);
          }}
        />
      )}
      {project && sheet?.is === "words" && <YourWordsSheet start={told?.words} onRewrite={(w, how) => void rewriteAll(w, how)} onClose={() => setSheet(null)} />}
      {project && sheet?.is === "site" && (
        <WebsiteSheet
          onClose={() => setSheet(null)}
          onSaved={(host) => {
            setSheet(null);
            setStep({ is: "siteSaved", host });
            setSaid(`Your blog now shows on ${host}.`);
          }}
        />
      )}
      {project && sheet?.is === "post" && (
        <PostSheet
          where={allWhere}
          direct={DIRECT_POSTING}
          onClose={() => setSheet(null)}
          onMyself={() => {
            setHandLead(null);
            go("handoff");
          }}
        />
      )}
    </div>
  );
}

/** The story: its line as the headline, and its three pieces to open one at a time. */
function StoryScreen({
  project,
  pieces,
  glow,
  asked,
  shoots,
  error,
  change,
  onGo,
}: {
  project: Project;
  pieces: Record<OutputKind, PieceState>;
  glow: OutputKind | null;
  /** He's asking about the headline (setup): it's lit, so it's plain which words he means. */
  asked: boolean;
  shoots: ProjectSummary[];
  error: string;
  change: (patch: Patch, apply: (p: Project) => void) => void;
  onGo: (s: Screen) => void;
}) {
  const line = storyLine(project);
  const allDone = ORDER.every((k) => !pieces[k].written || pieces[k].approved);
  const lineLocked = !line || !!project[line.source === "concept" ? "carousel" : line.source === "hook" ? "reel" : "blog"]?.approved;
  const saveLine = (text: string) => {
    if (!line) return;
    if (line.source === "concept") change({ carousel: { concept: text } }, (p) => void (p.carousel!.concept = text));
    else if (line.source === "hook") change({ reel: { hook: text } }, (p) => void (p.reel!.hook = text));
    else change({ blog: { title: text } }, (p) => void (p.blog!.title = text));
  };
  const hero = coverOf(project, "carousel") ?? project.photos[0]?.id;
  const others = alsoWaiting(shoots, project.id);
  return (
    <div className="nh-inner nh-in nh-storyscreen">
      <header className="nh-top" data-photo={hero ? "" : undefined}>
        {hero && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={full(project.id, hero)} alt="" decoding="async" />
        )}
        <div className="nh-herotext">
          <p className="nh-eyebrow">
            {project.name}, {project.photos.length} {project.photos.length === 1 ? "photo" : "photos"}
            {" · "}
            <Link href={`/projects/${project.id}`}>Photos and notes</Link>
          </p>
          <h1 className="nh-line" data-asked={asked ? "" : undefined}>
            {allDone ? "All three are yours." : line ? <Editable label="The line of this story" value={line.text} locked={lineLocked} onSave={saveLine} /> : project.name}
          </h1>
          {error && <p className="nh-error" role="alert">{error}</p>}
        </div>
      </header>
      <div className="nh-cards">
        {ORDER.map((kind) => {
          const cover = coverOf(project, kind);
          const state = pieces[kind];
          return (
            <button key={kind} type="button" className="nh-pcard" data-glow={glow === kind ? "" : undefined} data-approved={state.approved ? "" : undefined} onClick={() => onGo(kind)}>
              <span className="nh-pcardpic">
                {cover ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={full(project.id, cover)} alt="" decoding="async" />
                ) : (
                  <i />
                )}
                {state.approved && <span className="nh-stamp">Approved</span>}
              </span>
              <b>{PILL[kind]}</b>
              <small>{metaOf(project, kind)}</small>
            </button>
          );
        })}
      </div>
      {others.length > 0 && (
        <div className="nh-list" data-wide>
          <h2 className="nh-lab">Also waiting on you</h2>
          {others.map((s) => (
            <Link key={s.id} href={`/?shoot=${s.id}`}>
              <span>{s.name}</span>
              <span>{waitingWords(s)}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function coverOf(project: Project, kind: OutputKind): string | undefined {
  const there = (pid: string | null | undefined): pid is string => !!pid && project.photos.some((p) => p.id === pid);
  if (kind === "carousel") return project.carousel?.slides.map((s) => s.photoId).find(there);
  if (kind === "blog") return (project.blog?.photoIds ?? []).find(there);
  const reel = project.reel;
  return [reel?.coverPhotoId, ...(reel?.shots.map((s) => s.photoId) ?? [])].find(there);
}

function metaOf(project: Project, kind: OutputKind): string {
  if (kind === "carousel") {
    const n = project.carousel?.slides.filter((s) => s.photoId).length ?? 0;
    return project.carousel ? `${n} ${n === 1 ? "photo" : "photos"} and a caption` : "Not written yet";
  }
  if (kind === "blog") return project.blog ? "A story for your website" : "Not written yet";
  const reel = project.reel;
  if (!reel) return "Not written yet";
  const n = reel.shots.filter((s) => s.photoId).length;
  return `${n} ${n === 1 ? "photo" : "photos"}, about ${reelSeconds(reel.shots)} seconds`;
}

/** One piece: switch between the three at the top, the piece as it will look, and its tiles. */
function PieceScreen({
  kind,
  project,
  pieces,
  handle,
  siteName,
  change,
  busy,
  mode,
  error,
  onGo,
  onSheet,
  onWrite,
}: {
  kind: OutputKind;
  project: Project;
  pieces: Record<OutputKind, PieceState>;
  handle: string;
  siteName: string;
  change: (patch: Patch, apply: (p: Project) => void) => void;
  busy: DraftKind | "all" | null;
  mode: LeadMode;
  error: string;
  onGo: (s: Screen) => void;
  onSheet: (s: SheetOpen) => void;
  onWrite: (k: OutputKind) => void;
}) {
  const draft = project[kind];
  const props = { project, handle, siteName, change };
  const locked = !!draft?.approved;
  const tiles: { key: string; name: string; value: string; pics?: string[]; letters?: string[]; shape?: PostFrame; open: () => void; off?: string }[] = [];
  const where = placesFor(project.places, kind);
  if (kind === "carousel" && project.carousel) {
    const ids = project.carousel.slides.flatMap((s) => (s.photoId ? [s.photoId] : []));
    tiles.push({ key: "order", name: "Photo order", value: `${ids.length} photos, in the order they swipe`, pics: ids.slice(0, 3), open: () => onSheet({ is: "order" }), off: locked ? "Press Change to move them" : undefined });
    tiles.push({ key: "shape", name: "Shape", value: SHAPE_WORDS[project.carousel.frame ?? "portrait"], shape: project.carousel.frame ?? "portrait", open: () => onSheet({ is: "shape" }), off: locked ? "Press Change to change it" : undefined });
  }
  tiles.push({ key: "where", name: "Where it goes", value: placesWords(kind, where), letters: where.map((p) => PLACES[kind].find((x) => x.id === p)!.name[0]), open: () => onSheet({ is: "places", kind }) });

  return (
    <div className="nh-inner nh-in nh-piecescreen" data-kind={kind}>
      <div className="nh-piecetop">
        <button type="button" className="nh-back" onClick={() => onGo("story")}>‹ The story</button>
        <div className="nh-pills" role="group" aria-label="The three pieces">
          {ORDER.map((k) => (
            <button key={k} type="button" aria-current={k === kind ? "true" : undefined} onClick={() => onGo(k)}>
              <i data-state={pieces[k].approved ? "approved" : pieces[k].written ? "waiting" : "none"} aria-hidden />
              {PILL[k]}
              {pieces[k].approved && <span className="nh-sr">, approved</span>}
            </button>
          ))}
        </div>
      </div>
      <div className="nh-pieceboth">
        <section className="nh-preview" aria-label={PIECE_TITLE[kind]} data-glow={mode.is === "asking" || mode.is === "typing" ? "" : undefined} data-busy={mode.is === "rewriting" ? "" : undefined} data-approved={locked ? "" : undefined}>
          {!draft ? (
            <div className="nh-card nh-empty">
              <p>{busy === kind || busy === "all" ? "He is writing it now." : `There is no ${SAY[kind]} for this shoot yet.`}</p>
              <button type="button" className="nh-quiet" disabled={busy !== null} onClick={() => onWrite(kind)}>
                Write the {SAY[kind]}
              </button>
            </div>
          ) : kind === "carousel" ? (
            <PostPiece {...props} />
          ) : kind === "blog" ? (
            <BlogPiece {...props} />
          ) : (
            <ReelPiece {...props} />
          )}
          {locked && <span className="nh-stamp nh-stampbig">Approved</span>}
        </section>
        <aside className="nh-side">
          <h2>{PIECE_TITLE[kind]}</h2>
          <p className="nh-sub">
            {kind === "carousel"
              ? "Swipe it like a follower would. Tap the caption to change any words."
              : kind === "blog"
                ? "It reads like a page of your website. Tap any words to change them."
                : "Press play. Tap the words on it to change them, or a photo below to change its time."}
          </p>
          {error && <p className="nh-error" role="alert">{error}</p>}
          {draft && (
            <div className="nh-tiles">
              {tiles.map((t) => (
                <button key={t.key} type="button" className="nh-tile" disabled={!!t.off} onClick={t.open} aria-label={`${t.name}: ${t.value}${t.off ? `. ${t.off}` : ""}`}>
                  <span className="nh-tilepics" aria-hidden>
                    {t.pics?.map((pid) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={pid} src={thumb(project.id, pid)} alt="" decoding="async" />
                    ))}
                    {t.letters?.map((l, i) => <i key={i}>{l}</i>)}
                    {t.shape && <i data-shape={t.shape} />}
                  </span>
                  <b>{t.name}</b>
                  <small>{t.off ?? t.value}</small>
                </button>
              ))}
            </div>
          )}
          {kind === "reel" && draft && <p className="nh-note">Songs are added in Instagram or TikTok when you post. I left the Reel quiet so the song is yours to pick.</p>}
          {mode.is === "rewriting" && <p className="nh-voice" role="status">Redoing only this piece…</p>}
        </aside>
      </div>
    </div>
  );
}

/** He dozes after a while with nobody there; any touch, key or scroll wakes him. */
function useAwake(setDozing: (dozing: boolean) => void) {
  useEffect(() => {
    let timer = 0;
    const wake = () => {
      setDozing(false);
      clearTimeout(timer);
      timer = window.setTimeout(() => setDozing(true), DOZE_AFTER_MS);
    };
    const events = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
    events.forEach((e) => addEventListener(e, wake, { passive: true, capture: true }));
    wake();
    return () => {
      clearTimeout(timer);
      events.forEach((e) => removeEventListener(e, wake, { capture: true }));
    };
  }, [setDozing]);
}

/** His eyes follow the pointer, and glance to wherever you tap (not with Reduce motion). */
function useLooking(root: { current: HTMLElement | null }) {
  useEffect(() => {
    if (reduceMotion()) return;
    let frame = 0;
    let at: { x: number; y: number } | null = null;
    const look = () => {
      frame = 0;
      if (!at || !root.current) return;
      for (const him of root.current.querySelectorAll<HTMLElement>(".nh-him")) {
        const box = him.getBoundingClientRect();
        if (!box.width) continue;
        const dx = at.x - (box.left + box.width / 2);
        const dy = at.y - (box.top + box.height / 2);
        const far = Math.max(1, Math.hypot(dx, dy));
        const pull = Math.min(1, far / 160);
        him.style.setProperty("--nh-lx", ((dx / far) * pull).toFixed(2));
        him.style.setProperty("--nh-ly", ((dy / far) * pull).toFixed(2));
      }
    };
    const move = (e: PointerEvent) => {
      at = { x: e.clientX, y: e.clientY };
      if (!frame) frame = requestAnimationFrame(look);
    };
    addEventListener("pointermove", move, { passive: true });
    addEventListener("pointerdown", move, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("pointermove", move);
      removeEventListener("pointerdown", move);
    };
  }, [root]);
}

function ShootList({ title, shoots, wideOnly }: { title: string; shoots: ProjectSummary[]; wideOnly?: boolean }) {
  return (
    <div className="nh-list" data-wide={wideOnly ? "" : undefined}>
      <h2 className="nh-lab">{title}</h2>
      {shoots.map((s) => (
        <Link key={s.id} href={`/?shoot=${s.id}`}>
          <span>{s.name}</span>
          <span>
            {s.stage === "done" && <span className="nh-sq" aria-hidden />}
            {waitingWords(s)}
          </span>
        </Link>
      ))}
    </div>
  );
}

/** Nothing is waiting: the way in for a new shoot, and the last few shoots. */
function Nothing({ shoots, error }: { shoots: ProjectSummary[]; error: string }) {
  return (
    <div className="nh-inner nh-in" data-plain>
      <div className="nh-story">
        <h1 className="nh-hello">Nothing is waiting.</h1>
        <p className="nh-sub">Bring in a shoot and he will find the story in it.</p>
        {error && <p className="nh-error" role="alert">{error}</p>}
      </div>
      <section className="nh-drop">
        <svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <rect x="6" y="12" width="26" height="22" rx="4" />
          <path d="M12 8h22a4 4 0 0 1 4 4v18" />
          <path d="M6 28l8-8 6 6 4-4 8 8" />
        </svg>
        <h2>Bring in a shoot</h2>
        <p>The photos you would show a client. Four is enough to start. He only looks, he never changes them.</p>
        <Link href="/new" className="nh-primary">Choose photos</Link>
      </section>
      {shoots.length > 0 && <ShootList title="Earlier" shoots={shoots.slice(0, 3)} />}
    </div>
  );
}

/** A shoot with nothing written yet: its photos, and him writing (or the button that starts him). */
function NotWritten({ project, writing, stage, error, onWrite }: { project: Project; writing: boolean; stage: string | null; error: string; onWrite: () => void }) {
  return (
    <div className="nh-inner nh-in" data-plain>
      <div className="nh-story">
        <h1 className="nh-hello">{writing ? "Reading your photos." : "Ready when you are."}</h1>
        <p className="nh-sub">
          {project.photos.length} {project.photos.length === 1 ? "photo" : "photos"}. He only looks. He never changes them.
        </p>
      </div>
      <section className="nh-working">
        <div className="nh-sheetgrid" data-reading={writing ? "" : undefined}>
          {project.photos.slice(0, 12).map((p, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={p.id} src={thumb(project.id, p.id)} alt="" decoding="async" style={{ ["--i" as string]: i }} />
          ))}
        </div>
        <div>
          <h2>{project.name}</h2>
          {writing ? (
            <>
              <p className="nh-lab" role="status">{stage ?? "Writing"}</p>
              {seenWords(project) && <p className="nh-voice">{seenWords(project)}</p>}
            </>
          ) : project.photos.length === 0 ? (
            <Link href={`/projects/${project.id}`} className="nh-primary">Add photos</Link>
          ) : (
            <button type="button" className="nh-primary" onClick={onWrite}>Write the story</button>
          )}
          {error && <p className="nh-error" role="alert">{error}</p>}
          <Link href={`/projects/${project.id}`} className="nh-text" data-quiet style={{ display: "inline-flex", alignItems: "center" }}>Photos and notes</Link>
        </div>
      </section>
    </div>
  );
}

/** A few things he saw in the photos, in his words, once he has looked. */
function seenWords(project: Project): string {
  const counts = new Map<string, number>();
  for (const p of project.photos) for (const thing of p.seen ?? []) counts.set(thing, (counts.get(thing) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => t);
  if (!top.length) return "";
  const list = top.length === 1 ? top[0] : `${top.slice(0, -1).join(", ")} and ${top.at(-1)}`;
  return `I see ${list}.`;
}
