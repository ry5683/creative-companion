"use client";

import { useEffect, useMemo, useState } from "react";
import { reduceMotion } from "@/lib/access";
import { altText, blogHtml, blogText, copyRich, everythingZip, facebookCaption, googleUpdate, partFiles, photoIdsOf, pinLink, pinText, postCaption, reelCaption, reelWordsText, seoText, type Part } from "@/lib/handOff";
import { placesFor } from "@/lib/places";
import { destinations, onlyThere, openLink, safeName, stepsFor, STEPS_CHECKED, type Destination, type Device, type StepAction } from "@/lib/postYourself";
import { canShareFiles, copyNow, downloadFiles, isTouchDevice } from "@/lib/shareToApp";
import type { Project } from "@/lib/types";
import type { LeadButton } from "./Lead";
import { thumb } from "./Pieces";

/**
 * "I'll post it myself": (1) save everything in one go, (2) where are you
 * posting?, (3) one place at a time, step by step, with the step's own
 * button beside it. Companion's strip says which step you're on and holds
 * Next step (onLead). Which places are done is kept in this browser.
 */

type Stage = { is: "save" } | { is: "list" } | { is: "place"; id: string };

export interface HandOffLead {
  line: string;
  buttons: LeadButton[];
}

const postedKey = (shoot: string) => `cc-posted-${shoot}`;
function readPosted(shoot: string): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(postedKey(shoot)) ?? "[]");
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function PostYourself({ project, onLead, onHome }: { project: Project; onLead: (lead: HandOffLead) => void; onHome: () => void }) {
  const [stage, setStage] = useState<Stage>({ is: "save" });
  const [device, setDevice] = useState<Device>("computer");
  const [posted, setPosted] = useState<string[]>([]);
  const [step, setStep] = useState(0);
  const [ticked, setTicked] = useState<number[]>([]);
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [showOrder, setShowOrder] = useState(false);

  useEffect(() => {
    // Read after the first paint: the server has no browser storage or pointer.
    /* eslint-disable react-hooks/set-state-in-effect */
    setDevice(isTouchDevice() ? "phone" : "computer");
    setPosted(readPosted(project.id));
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [project.id]);

  const approved = (["carousel", "blog", "reel"] as const).filter((k) => project[k]?.approved);
  const places = { carousel: placesFor(project.places, "carousel"), blog: placesFor(project.places, "blog"), reel: placesFor(project.places, "reel") };
  const facts = { folder: safeName(project.name), slides: photoIdsOf(project, "post").length, reelPhotos: photoIdsOf(project, "reel").length, blogPhotos: photoIdsOf(project, "blog").length };
  const list = useMemo(
    () => destinations({ approved: [...approved], places, slides: facts.slides, reelPhotos: facts.reelPhotos, blogPhotos: facts.blogPhotos }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project],
  );
  const parts: Part[] = [...(approved.includes("carousel") ? ["post" as const] : []), ...(approved.includes("reel") ? ["reel" as const] : []), ...(approved.includes("blog") ? ["blog" as const] : [])];
  const phone = device === "phone";
  const sheetOk = phone && canShareFiles();

  const mark = (id: string, on: boolean) => {
    const next = on ? [...new Set([...posted, id])] : posted.filter((x) => x !== id);
    setPosted(next);
    try {
      localStorage.setItem(postedKey(project.id), JSON.stringify(next));
    } catch {
      // Private mode: kept for this visit only.
    }
  };
  const say = (key: string, words: string) => {
    setSaved((s) => ({ ...s, [key]: words }));
    setTimeout(() => setSaved((s) => ({ ...s, [key]: "" })), 2400);
  };
  const copy = async (key: string, text: string) => say(key, (await copyNow(text)) ? "Copied" : "Couldn't copy");

  const savePart = async (part: Part) => {
    setBusy(part);
    try {
      const files = await partFiles(project, part, `${part}-`);
      if (sheetOk && navigator.canShare?.({ files })) {
        await navigator.share({ files }).then(
          () => say(part, "Saved"),
          (e: Error) => (e.name === "AbortError" ? undefined : downloadFiles(files).then(() => say(part, "Saved"))),
        );
      } else {
        await downloadFiles(files);
        say(part, "Saved");
      }
    } catch {
      say(part, "That didn't work. Try again?");
    } finally {
      setBusy(null);
    }
  };
  const saveAll = async () => {
    setBusy("all");
    try {
      const zip = await everythingZip(project, parts, (done, total) => setSaved((s) => ({ ...s, all: `Getting photo ${done} of ${total}` })));
      await downloadFiles([zip]);
      say("all", `Saved ${zip.name}`);
    } catch (e) {
      say("all", (e as Error).message || "That didn't work. Try again?");
    } finally {
      setBusy(null);
    }
  };

  const dest = stage.is === "place" ? list.find((d) => d.id === stage.id) : undefined;
  const steps = dest ? stepsFor(dest, device, facts) : [];
  const nextUp = list.find((d) => !posted.includes(d.id));
  const open = (d: Destination) => {
    setStage({ is: "place", id: d.id });
    setStep(0);
    setTicked([]);
    setShowOrder(false);
    window.scrollTo?.({ top: 0 });
    document.querySelector(".nh-main")?.scrollTo?.({ top: 0 });
  };

  // The step he lights up comes into view.
  useEffect(() => {
    if (stage.is !== "place") return;
    document.querySelector<HTMLElement>(".nh-steps > li[data-now]")?.scrollIntoView({ block: "center", behavior: reduceMotion() ? "auto" : "smooth" });
  }, [stage, step]);

  // His line and button for where you are.
  useEffect(() => {
    if (stage.is === "save") {
      onLead({ line: "First, save everything. One tap.", buttons: [{ key: "next", label: "Next: post it", primary: true, onClick: () => setStage({ is: "list" }) }] });
    } else if (stage.is === "list") {
      onLead(
        nextUp
          ? { line: posted.length ? `${posted.length} of ${list.length} posted. Next?` : "Where first? I'll take you through it.", buttons: [{ key: "go", label: `Start with ${nextUp.name}`, primary: true, onClick: () => open(nextUp) }] }
          : { line: list.length ? "All posted. Nice work." : "Pick where each piece goes first.", buttons: [{ key: "home", label: "Back to Home", primary: true, onClick: onHome }] },
      );
    } else if (dest) {
      const last = step >= steps.length - 1;
      onLead({
        line: `Step ${Math.min(step + 1, steps.length)} of ${steps.length}. I've lit it up.`,
        buttons: [
          last
            ? { key: "done", label: "I posted it", primary: true, onClick: () => (mark(dest.id, true), setStage({ is: "list" })) }
            : { key: "step", label: "Next step", primary: true, onClick: () => (setTicked((t) => [...new Set([...t, step])]), setStep(step + 1)) },
        ],
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, step, steps.length, posted, device]);

  const actionFor = (a: StepAction, d: Destination): { label: string; run: () => void; href?: string } | null => {
    const key = `${d.id}:${a}`;
    const words = (label: string, text: string) => (text.trim() ? { label: saved[key] || label, run: () => void copy(key, text) } : null);
    switch (a) {
      case "open": {
        const href = openLink(d, device);
        if (!href) return null;
        return { label: `Open ${d.place === "facebook" && !phone ? "Meta Business Suite" : d.place === "tiktok" && !phone ? "TikTok Studio" : d.name.replace(/ (post|Reel)$/, "")}`, run: () => undefined, href };
      }
      case "caption":
        return words("Copy caption", d.kind === "reel" ? reelCaption(project) : d.place === "facebook" ? facebookCaption(project) : postCaption(project));
      case "words":
        return words("Copy the words", reelWordsText(project));
      case "update":
        return words("Copy the short update", googleUpdate(project));
      case "pin":
        return words("Copy title and description", pinText(project));
      case "link":
        return words("Copy blog link", pinLink(project));
      case "seo":
        return words("Copy search title", seoText(project));
      case "alt":
        return words("Copy alt text", altText(project));
      case "blog":
        return { label: saved[key] || "Copy the blog", run: () => void copyRich(blogHtml(project), blogText(project)).then((ok) => say(key, ok ? "Copied" : "Couldn't copy")) };
      case "order":
        return { label: showOrder ? "Hide the order" : "Show me the order", run: () => setShowOrder((s) => !s) };
      default:
        return null;
    }
  };

  if (stage.is === "save") {
    const rows: { key: Part; label: string; n: number }[] = parts.map((part) => ({
      key: part,
      label: part === "post" ? "The post's photos" : part === "reel" ? "The Reel's photos" : "The blog's photos",
      n: photoIdsOf(project, part).length,
    }));
    return (
      <div className="nh-inner nh-in nh-handoff">
        <button type="button" className="nh-back" onClick={onHome}>‹ All three</button>
        <h1 className="nh-hello">Save everything</h1>
        <p className="nh-sub">
          {phone ? "Photos go to your Photos app, in order, so 1 sits before 2. Words go on your clipboard when you need them." : `One download: a folder called ${facts.folder} with the photos in order and all the words.`}
        </p>
        {!phone && (
          <div className="nh-saveall">
            <button type="button" className="nh-primary" disabled={busy !== null} onClick={() => void saveAll()}>
              {busy === "all" ? "Getting it ready" : "Download everything"}
            </button>
            <span className="nh-note" aria-live="polite">{saved.all}</span>
          </div>
        )}
        <ul className="nh-rows">
          {rows.map((r) => (
            <li key={r.key}>
              <span>
                <b>{r.label}</b>
                <small>{r.n} {r.n === 1 ? "photo" : "photos"}{r.key === "post" ? ", cut to the post's shape" : r.key === "reel" ? ", tall for a Reel" : ""}</small>
              </span>
              <button type="button" className="nh-quiet" disabled={busy !== null || r.n === 0} onClick={() => void savePart(r.key)}>
                {busy === r.key ? "Getting them ready" : saved[r.key] || (phone ? `Save ${r.n}` : `Download ${r.n}`)}
              </button>
            </li>
          ))}
          {approved.includes("carousel") && (
            <li>
              <span><b>The post&apos;s caption</b><small>{postCaption(project).slice(0, 80)}…</small></span>
              <button type="button" className="nh-quiet" onClick={() => void copy("cap", postCaption(project))}>{saved.cap || "Copy caption"}</button>
            </li>
          )}
          {approved.includes("reel") && (
            <li>
              <span><b>The Reel&apos;s words and caption</b><small>One line for each photo, then the caption</small></span>
              <button type="button" className="nh-quiet" onClick={() => void copy("reelw", `${reelWordsText(project)}\n\n${reelCaption(project)}`)}>{saved.reelw || "Copy"}</button>
            </li>
          )}
          {approved.includes("blog") && (
            <li>
              <span><b>The blog</b><small>Headings and paragraphs, with where each photo goes</small></span>
              <button type="button" className="nh-quiet" onClick={() => void copyRich(blogHtml(project), blogText(project)).then((ok) => say("blog", ok ? "Copied" : "Couldn't copy"))}>{saved.blog || "Copy the blog"}</button>
            </li>
          )}
        </ul>
        {phone && approved.includes("blog") && <p className="nh-note">A blog is easier from a computer: open this shoot there and press Post or download.</p>}
      </div>
    );
  }

  if (stage.is === "list" || !dest) {
    const done = list.filter((d) => posted.includes(d.id)).length;
    return (
      <div className="nh-inner nh-in nh-handoff">
        <button type="button" className="nh-back" onClick={() => setStage({ is: "save" })}>‹ Saved files</button>
        <h1 className="nh-hello">Where are you posting?</h1>
        <div className="nh-fill" role="progressbar" aria-label="Posted" aria-valuemin={0} aria-valuemax={list.length} aria-valuenow={done}>
          <i style={{ width: `${list.length ? (done / list.length) * 100 : 0}%` }} />
        </div>
        <p className="nh-note">{done} of {list.length} posted</p>
        <ul className="nh-dests">
          {list.map((d) => (
            <li key={d.id}>
              <button type="button" onClick={() => open(d)} data-done={posted.includes(d.id) ? "" : undefined}>
                <span className="nh-badge" data-place={d.place} aria-hidden>{d.mark}</span>
                <span>
                  <b>{d.name}</b>
                  <small>{d.what}</small>
                </span>
                <span className="nh-state">{posted.includes(d.id) ? "Posted" : "Not yet"} ›</span>
              </button>
            </li>
          ))}
        </ul>
        {list.length === 0 && <p className="nh-sub">No places are ticked. Open a piece and use Where it goes.</p>}
      </div>
    );
  }

  const extras = onlyThere(dest);
  const order = photoIdsOf(project, dest.kind === "reel" ? "reel" : dest.kind === "blog" ? "blog" : "post");
  return (
    <div className="nh-inner nh-in nh-handoff">
      <button type="button" className="nh-back" onClick={() => setStage({ is: "list" })}>‹ Where are you posting?</button>
      <div className="nh-desthead">
        <span className="nh-badge" data-place={dest.place} aria-hidden>{dest.mark}</span>
        <h1>{dest.name}</h1>
        <div className="nh-switch" role="group" aria-label="Where you're posting from">
          {(["phone", "computer"] as const).map((d) => (
            <button key={d} type="button" aria-pressed={device === d} onClick={() => (setDevice(d), setStep(0), setTicked([]))}>
              {d === "phone" ? "On your phone" : "On a computer"}
            </button>
          ))}
        </div>
      </div>
      <p className="nh-note">{dest.what}</p>
      <ol className="nh-steps">
        {steps.map((s, i) => {
          const act = s.action ? actionFor(s.action, dest) : null;
          return (
            <li key={`${device}${i}`} data-now={i === step ? "" : undefined} data-done={ticked.includes(i) ? "" : undefined}>
              <button type="button" className="nh-stepnum" aria-label={`Step ${i + 1}${ticked.includes(i) ? ", done" : ""}. Tap to mark it done.`} aria-pressed={ticked.includes(i)} onClick={() => setTicked((t) => (t.includes(i) ? t.filter((x) => x !== i) : [...t, i]))}>
                {ticked.includes(i) ? "✓" : i + 1}
              </button>
              <div onClick={() => setStep(i)}>
                <p>{s.text}</p>
                {s.hint && <small>{s.hint}</small>}
                {act &&
                  (act.href ? (
                    <a className="nh-quiet" href={act.href} target="_blank" rel="noopener noreferrer">{act.label}</a>
                  ) : (
                    <button type="button" className="nh-quiet" onClick={act.run}>{act.label}</button>
                  ))}
                {s.action === "order" && showOrder && (
                  <ol className="nh-mini" aria-label="The order to pick them in">
                    {order.map((id, n) => (
                      <li key={id + n}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={thumb(project.id, id)} alt={`Photo ${n + 1}`} decoding="async" />
                        <span aria-hidden>{n + 1}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {extras.length > 0 && (
        <section className="nh-extras">
          <h2>Only {dest.name.replace(/ (post|Reel)$/, "").replace("Your blog", "your website")} can set these</h2>
          <ul>
            {extras.map((x) => (
              <li key={x.name}>
                <b>{x.name}</b>
                <small>{x.hint}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="nh-row">
        <button type="button" className="nh-primary" onClick={() => (mark(dest.id, true), setStage({ is: "list" }))}>I posted it</button>
        <button type="button" className="nh-text" data-quiet onClick={() => setStage({ is: "list" })}>Not now</button>
        {posted.includes(dest.id) && (
          <button type="button" className="nh-text" data-quiet onClick={() => mark(dest.id, false)}>Mark as not posted</button>
        )}
      </div>
      <p className="nh-note">Steps checked {STEPS_CHECKED}. Apps move their buttons now and then.</p>
    </div>
  );
}

