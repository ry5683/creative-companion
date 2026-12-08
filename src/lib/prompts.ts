import { PIN_TITLE_LIMIT, type Platform } from "./platforms";
import { limitsForWriter } from "./okToPost";
import { throwbackForWriter } from "./throwback";
import { testimonialForWriter } from "./testimonials";
import type { LightroomPhoto, LightroomSession, Project } from "./types";

/**
 * Builds the text sent to the AI. Short labels (D1, N1, P1) stand in for
 * internal ids so the model can say what each sentence is based on.
 */

export const SYSTEM_PROMPT = `You help a photographer or videographer draft marketing content about one shoot: a wedding, an event, a portrait, family or brand session, or any other job. "The photographer" below means whoever shot it, in photos or video. The photographer reviews and edits everything before it is used.

Rules you must follow:
1. State only facts found in CONFIRMED DETAILS, PHOTOGRAPHER'S NOTES, photo descriptions, the photographer's own Lightroom captions, titles and keywords, their Resolve marker notes and names, or the approved narrative when one is supplied. Ratings, picks and colour labels show which photos the photographer valued; they are not facts about the shoot. Never invent names, places, venues, vendors, dates, times, numbers, weather, quotes or events.
2. You may describe what is plainly visible in an attached photo. When a photo plainly shows the main people of the shoot (for example a couple, a family or the client) and CONFIRMED DETAILS names them, you may refer to them by those names. Do not name or guess the identity or relationship of anyone else unless a photo description says who they are, and do not guess where a photo was taken.
3. If something you would normally include is missing, leave it out. Do not use placeholders such as "[venue]" and do not ask questions.
4. Write in first person as the photographer ("I"), in plain, warm language. No hashtags and no emoji.
5. Do not put feelings, intentions, memories or opinions in the photographer's mouth unless they appear in PHOTOGRAPHER'S NOTES. Never add lines such as "I was glad to be there", "it makes me smile every time" or "thank you for letting me be part of your day" on your own, and do not describe sounds, moods or what happened between photos unless the notes say so.
6. Do not claim awards, rankings or results, and do not promise outcomes to future clients.
7. Write about the shoot itself (the people, the place and what happened), not about the photographs or the act of taking them. In narratives, captions for the whole post and blog posts, avoid phrases such as "I photographed", "in this photo", "I framed", "my photos" and "these frames", and do not list colours or objects for their own sake.
8. Use each thing the photographer said in the notes once in a piece. Never repeat a sentence from the notes, and never say you are repeating yourself.
9. When the material is thin, write less. A short, specific piece is better than a padded one.
10. Photo descriptions are material to draw on, not a checklist. Do not turn them into an inventory of who stood where or what was on the tables; choose what matters to the story and leave the rest out.
11. Reply with a single JSON object exactly matching the format requested, and nothing else.`;

/** Short labels for the AI (D1 for a detail, N1 for a note, P1 for a photo) mapped to the app's own ids. */
export interface Labels {
  details: Map<string, string>;
  notes: Map<string, string>;
  photos: Map<string, string>;
}

/** Numbers the shoot's details, notes and photos in order. The same numbering reads the AI's reply back. */
export function buildLabels(project: Project): Labels {
  return {
    details: new Map(project.details.map((d, i) => [`D${i + 1}`, d.id])),
    notes: new Map(project.notes.map((n, i) => [`N${i + 1}`, n.id])),
    photos: new Map(project.photos.map((p, i) => [`P${i + 1}`, p.id])),
  };
}

/** The shared context block. Empty sections are left out entirely. */
export function buildContext(project: Project): string {
  const sections: string[] = [`PROJECT NAME\n${project.name}`];

  const details = project.details.filter((d) => d.value.trim());
  if (details.length > 0) {
    sections.push(
      "CONFIRMED DETAILS (facts the photographer has confirmed)\n" +
        project.details
          .map((d, i) => (d.value.trim() ? `D${i + 1}. ${d.label.trim() || "Detail"}: ${d.value.trim()}` : null))
          .filter(Boolean)
          .join("\n"),
    );
  }

  const throwback = throwbackForWriter(project);
  if (throwback) sections.push(throwback);

  const words = testimonialForWriter(project);
  if (words) sections.push(words);

  const limits = limitsForWriter(project);
  if (limits) sections.push(limits);

  const credits = (project.credits ?? []).filter((c) => c.name.trim());
  if (credits.length > 0) {
    sections.push(
      "VENDOR CREDITS (confirmed by the photographer; the app adds the credits and @usernames to each post itself, so never write @usernames or a list of vendors; you may name one in the text where it fits the story)\n" +
        credits.map((c) => `${c.role || "Vendor"}: ${c.name}`).join("\n"),
    );
  }

  const notes = project.notes.filter((n) => n.text.trim());
  if (notes.length > 0) {
    sections.push(
      "PHOTOGRAPHER'S NOTES (the photographer's own words)\n" +
        project.notes
          .map((n, i) => (n.text.trim() ? `N${i + 1}. ${n.text.trim()}` : null))
          .filter(Boolean)
          .join("\n"),
    );
  }

  if (project.photos.length > 0) {
    sections.push(
      "PHOTOS (attached in this order)\n" +
        project.photos
          .map((p, i) => {
            const parts: string[] = [];
            if (p.mediaKind === "video") {
              parts.push(`[video clip${p.durationSeconds ? `, ${p.durationSeconds}s` : ""}]`);
            }
            parts.push(p.description.trim() || "(no description given)");
            if (p.videoTranscript?.trim()) {
              parts.push(`spoken audio transcript: "${p.videoTranscript.trim()}"`);
            }
            return `P${i + 1}. ${parts.join(" · ")}`;
          })
          .join("\n"),
    );
  }

  const session = buildSessionContext(project);
  if (session) sections.push(session);

  return sections.join("\n\n");
}

const describeLightroom = (p: LightroomPhoto): string =>
  [
    p.rating > 0 ? `rated ${p.rating} of 5` : "",
    p.pick === "pick" ? "flagged as a pick" : p.pick === "reject" ? "rejected" : "",
    p.label ? `${p.label} label` : "",
    p.title ? `title: ${p.title}` : "",
    p.caption ? `caption: ${p.caption}` : "",
    p.keywords.length ? `keywords: ${p.keywords.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("; ");

/**
 * What the photographer did in Lightroom Classic, from the plugin's sessions:
 * the attached photos' ratings, picks and their own captions and keywords,
 * then other highly rated photos that were not attached. Edit settings and
 * time spent are left out: they invite the AI to imagine moods.
 */
export function buildSessionContext(project: Project): string {
  const lightroom = (project.sessions ?? []).filter((s) => s.source !== "resolve");
  const resolve = (project.sessions ?? []).filter((s) => s.source === "resolve");
  return [buildLightroomContext(project, lightroom), buildResolveContext(project, resolve)].filter(Boolean).join("\n\n");
}

/**
 * A Resolve timeline: the clips in order with the photographer's marker notes
 * and names, flags and keywords. The attached stills come from these clips.
 */
function buildResolveContext(project: Project, sessions: LightroomSession[]): string {
  const latest = sessions.at(-1);
  if (!latest || latest.photos.length === 0) return "";
  const labels = new Map(project.photos.map((photo, index) => [photo.lrId, `P${index + 1}`]));
  const lines = [
    `DAVINCI RESOLVE TIMELINE (the video the photographer edited${latest.timeline ? `: "${latest.timeline}"` : ""}; clips in order, with their own marker notes)`,
    ...latest.photos.map((clip, index) => {
      const still = labels.get(clip.lrId);
      const notes = [
        clip.pick === "pick" ? "flagged" : "",
        clip.title ? `marker names: ${clip.title}` : "",
        clip.caption ? `marker notes: ${clip.caption}` : "",
        clip.keywords.length ? `keywords: ${clip.keywords.join(", ")}` : "",
      ].filter(Boolean);
      return `${index + 1}. ${clip.seconds} s${still ? ` (still attached as ${still})` : ""}${notes.length ? `; ${notes.join("; ")}` : ""}`;
    }),
  ];
  return lines.join("\n");
}

/**
 * What the photographer did in Lightroom with the photos the AI can see (ratings, picks, keywords, captions, edit notes),
 * as part of the request. Empty when the shoot has no Lightroom photos.
 */
function buildLightroomContext(project: Project, sessions: LightroomSession[]): string {
  const byId = new Map<string, LightroomPhoto>();
  let seen = 0;
  for (const session of sessions) {
    seen += session.seen;
    for (const photo of session.photos) byId.set(photo.lrId, photo);
  }
  if (byId.size === 0) return "";
  const attached = project.photos
    .map((photo, index) => ({ label: `P${index + 1}`, lr: photo.lrId ? byId.get(photo.lrId) : undefined }))
    .filter((entry): entry is { label: string; lr: LightroomPhoto } => !!entry.lr);
  const attachedIds = new Set(attached.map((entry) => entry.lr.lrId));
  const others = [...byId.values()]
    .filter((p) => !attachedIds.has(p.lrId) && p.pick !== "reject" && (p.rating >= 4 || p.pick === "pick") && describeLightroom(p))
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 20);
  const picks = [...byId.values()].filter((p) => p.pick === "pick").length;
  const lines = [
    "LIGHTROOM SESSION (what the photographer did while editing in Lightroom Classic)",
    `Looked at ${seen} photos; ${picks} flagged as picks.`,
    ...attached.map(({ label, lr }) => `${label}: ${describeLightroom(lr) || "no rating or notes"}`),
  ];
  if (others.length) {
    lines.push("Other photos they rated highly (not attached):");
    lines.push(...others.map((p) => `- ${describeLightroom(p)}`));
  }
  return lines.join("\n");
}

/** The request for the story of the shoot, written from the facts, notes and photos. */
export function buildNarrativePrompt(project: Project): string {
  return `${buildContext(project)}

TASK
Write a proposed narrative of this shoot, in the order things happened. It is the shared source for later blog and social drafts.
- Build it around PHOTOGRAPHER'S NOTES when there are any: they are the story. Use the photos as supporting detail, not as a list to describe one by one.
- With notes: 3 or 4 short paragraphs, 150 to 250 words.
- Without notes: keep to what the confirmed details and photos support, in 2 or 3 short paragraphs of 90 to 150 words. Say less rather than pad.

FORMAT
{"paragraphs":[{"text":"paragraph text","basis":["D1","N2","P3"]}]}
"basis" lists the labels of the details, notes and photos each paragraph draws on.`;
}

/**
 * Words for the places a social post also goes that need their own shape:
 * a Pinterest pin (found by searching) and a Google Business Profile update
 * (seen by people nearby looking for a photographer).
 */
function extraPlacesTask(places: readonly Platform[]): { task: string; format: string } {
  const task: string[] = [];
  const format: string[] = [];
  if (places.includes("pinterest")) {
    task.push(
      `- "pinterest": a Pinterest pin, which people find by searching. "title": at most ${PIN_TITLE_LIMIT} characters, the kind of shoot and the place (when given) in plain search words. "description": 150 to 450 characters, plain and specific, for someone planning their own; no hashtags.`,
    );
    format.push(`"pinterest":{"title":"...","description":"..."}`);
  }
  if (places.includes("google")) {
    task.push(
      `- "google": an update for the photographer's Google Business Profile, seen on Google Search and Maps by people nearby looking for a photographer: 2 to 4 plain sentences, at most 1000 characters, saying what the shoot was and where (when given). No hashtags, no emoji, no prices or phone numbers.`,
    );
    format.push(`"google":"..."`);
  }
  return { task: task.length ? `\n${task.join("\n")}` : "", format: format.length ? `,${format.join(",")}` : "" };
}

/** The request for the social post, written from the story. `places` adds Pinterest and Google words when they are among the places it goes. */
export function buildCarouselPrompt(project: Project, narrative: string, places: readonly Platform[] = []): string {
  const extra = extraPlacesTask(places);
  return `${buildContext(project)}

APPROVED NARRATIVE (approved by the photographer)
${narrative}

TASK
Propose an Instagram carousel for this shoot.
- "concept": one or two sentences on the idea that ties the slides together.
- "slides": one entry per chosen photo, in posting order, using between ${Math.min(5, project.photos.length)} and ${Math.min(8, project.photos.length)} of the photos listed above so the carousel covers the whole shoot. "photo" is the photo's label. "caption" is at most 20 words about that slide.
- "postCaption": the caption for the whole post, 40 to 120 words. Do not walk through the slides one by one; the slides already do that.${extra.task}

FORMAT
{"concept":"...","slides":[{"photo":"P1","caption":"..."}],"postCaption":"..."${extra.format}}`;
}

/** The request for the TikTok script, written from the story. */
export function buildReelPrompt(project: Project, narrative: string): string {
  // Beats can reuse photos, so even a shoot of one or two photos can reach 12 seconds.
  const fewest = 4;
  const most = 10;
  return `${buildContext(project)}

APPROVED NARRATIVE (approved by the photographer)
${narrative}

TASK
Write a script for a short vertical video (a TikTok or Instagram Reel) made from these photos, following the shoot as the approved narrative tells it. Build it the way TikToks that hold attention are built: a hook in the first 2 seconds, a setup, a turn or twist around the middle, a payoff, a call to action when there is something to act on, and an ending that loops cleanly back to the start.
- "hook": the opening line shown on screen in the first two seconds, at most 10 words, specific to this shoot and using only supplied facts. No clickbait and no questions to the viewer.
- "shots": between ${fewest} and ${most} shots (the beats of the video), in the order they play. A photo may be used for more than one beat. "photo" is the photo's label. "seconds" is how long the beat lasts, from 1.5 to 4. "role" is one of hook, setup, story, build, twist, payoff, cta, loop. "text" is on-screen text of at most 8 words, or "" for none. "voiceover" is what the photographer could say over that beat, at most 20 words, or "" for a music-only beat. "camera" is one of punch (punch in on the cut), push (slow push in), pull (slow pull out), panRight, panLeft, drift. "sound" is a short sound cue for the beat ("espresso machine hiss", "music cuts for half a beat"), or "". Keep the whole video between 12 and 30 seconds. The last beat should cut cleanly back to the first.
- "coverPhoto": the label of the photo that makes the cover (the still people see on the profile grid).
- "cover": the words on the cover, at most 8 words, or "" for none.
- "caption": the post caption, 20 to 60 words. Do not walk through the beats one by one.
- "music": one or two sentences on the sound to look for in TikTok's sound library: the mood, the tempo (slow, mid-tempo, upbeat, or a BPM range) and the genre or instruments, and how loud it sits under the voiceover. Never name a song, artist or album.

FORMAT
{"hook":"...","shots":[{"photo":"P1","seconds":2.5,"role":"hook","text":"","voiceover":"","camera":"punch","sound":""}],"coverPhoto":"P1","cover":"...","caption":"...","music":"..."}`;
}

/** The request for the blog post, written from the story. */
export function buildBlogPrompt(project: Project, narrative: string): string {
  return `${buildContext(project)}

APPROVED NARRATIVE (approved by the photographer)
${narrative}

TASK
Write a blog post draft about this shoot. Cover the whole shoot as the approved narrative tells it, from beginning to end, not only its opening.
- Aim for 350 to 550 words only if the narrative and details support that much. If they do not, write 150 to 300 words and stop.
- Do not restate the introduction in the closing section.
- "title": a specific title using only supplied facts.
- "body": Markdown with two to five "## " subheadings.${
    project.photos.length > 0
      ? `
- "photos": the labels of ${Math.min(3, project.photos.length)} to ${Math.min(6, project.photos.length)} photos to show with the post, in the order they should appear, chosen so they follow the shoot as the post tells it. Choose them from the attached images; do not describe them in the text.`
      : ""
  }

FORMAT
{"title":"...","body":"markdown text"${project.photos.length > 0 ? ',"photos":["P1"]' : ""}}`;
}
