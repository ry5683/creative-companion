import { listComponents } from "../components";
import { SIMILAR, similarity } from "../scope";
import { namesFromNote } from "../shootNames";
import { mockPlan } from "../voiceAgent/agent";
import type { AIProvider, AIRequest } from "./provider";

/**
 * A stand-in provider that needs no key and no network. It builds drafts
 * only from what the photographer supplied, so the whole workflow can be
 * run and tested offline. Its writing is plain on purpose.
 */
export class MockProvider implements AIProvider {
  readonly name = "mock";

  async complete(request: AIRequest): Promise<string> {
    // The placeholder writer costs nothing; report that so measurements are complete.
    request.onUsage?.({ provider: "mock", model: "mock", inputTokens: 0, outputTokens: 0, seconds: 0 });
    if (request.kind === "voice") {
      const none = "Placeholder. Add an AI key to have this written from your samples.";
      return JSON.stringify({
        tone: "Placeholder profile: the demo writer cannot read your samples.",
        vocabulary: none,
        sentences: none,
        storytelling: none,
        avoid: "",
        blog: { conventions: none, openings: "", closings: "" },
        caption: { conventions: none, openings: "", closings: "" },
      });
    }
    if (request.kind === "talk") {
      return "- Placeholder: add an AI key to have this written from what you said.\n- Your answers are kept, so it can be written later.";
    }
    if (request.kind === "match") {
      // Offline stand-in: shared words only, as matching worked before meaning.ts. It never sees a conflict.
      const [, fresh = ""] = /^NEW: (.*)$/m.exec(request.user) ?? [];
      const same = [...request.user.matchAll(/^(E\d+): (.*)$/gm)].filter(([, , text]) => similarity(text, fresh) >= SIMILAR).map(([, label]) => label);
      return JSON.stringify({ same, conflicts: [] });
    }
    if (request.kind === "sample") {
      // Offline stand-in: the shoot's first line, plainly. It cannot write in anyone's voice.
      const shoot = /THE SHOOT\n(.*)/.exec(request.user)?.[1] ?? "A shoot.";
      return `Placeholder caption (add an AI key to hear your voice): ${shoot}`;
    }
    if (request.kind === "lesson") {
      // Offline stand-in: notices only one thing, a noticeably shorter approved version.
      const [, before = "", after = ""] = /<<<\n([\s\S]*?)\n>>>[\s\S]*<<<\n([\s\S]*?)\n>>>/.exec(request.user) ?? [];
      const shorter = after.length > 0 && after.length < before.length - 40;
      return JSON.stringify({ lesson: shorter ? "Keep it shorter than a first draft usually is." : null });
    }
    if (request.kind === "seo") {
      // Offline stand-in: the post's title, cut to fit, and a plain line for each photo.
      const title = /THE BLOG POST\n# (.*)/.exec(request.user)?.[1]?.trim() ?? "A shoot";
      return JSON.stringify({
        keyword: title.split(/\s+/).slice(0, 4).join(" "),
        seoTitle: title.slice(0, 60),
        description: `Placeholder description for ${title}. Add an AI key for a real one.`.slice(0, 155),
        slug: title,
        alt: Object.fromEntries(request.images.map((image) => [image.label, `Placeholder description of ${image.label}.`])),
      });
    }
    if (request.kind === "suggest") {
      // Offline stand-in: "at Rosewood Barn" becomes a venue.
      const venue = /\bat ((?:[A-Z][a-z]+ ?){1,4})/.exec(request.user.split("THE PHOTOGRAPHER'S NOTES")[1] ?? "")?.[1]?.trim();
      return JSON.stringify({ details: venue ? [{ label: "Venue", value: venue }] : [] });
    }
    if (request.kind === "people") {
      // Offline stand-in: names said while a photo was selected, and capitalised keywords.
      const photos = [...request.user.matchAll(/^(P\d+) \([^)]*\): (.*)$/gm)].map(([, id, tags]) => {
        const said = /names said while it was selected: ([^;]*)/.exec(tags)?.[1] ?? "";
        const keywords = (/keywords: ([^;]*)/.exec(tags)?.[1] ?? "").split(", ").filter((k) => /^[A-Z][a-z]+( [A-Z][a-z]+)?$/.test(k));
        return { id, who: [...said.split(", ").filter(Boolean), ...keywords].join(", ") };
      });
      return JSON.stringify({ photos });
    }
    if (request.kind === "shape") {
      // Offline stand-in: a little party hat, whatever was asked for.
      return JSON.stringify({ back: [{ t: "poly", pts: [14, 2, 26, -24, 38, 2], fill: "you" }, { t: "circle", cx: 26, cy: -25, r: 3.5, fill: "light" }], front: [], say: "ta-da" });
    }
    if (request.kind === "seen") {
      // Offline stand-in: it can't look at photos.
      return JSON.stringify({ seen: [] });
    }
    if (request.kind === "names") {
      // Offline stand-in: names from the note and client, as the app's own fallback does.
      const note = /^Their note: (.*)$/m.exec(request.user)?.[1] ?? "";
      const client = /client work for "([^"]*)"/.exec(request.user)?.[1] ?? "";
      const declined = [...(/They turned down: (.*)\. Go/.exec(request.user)?.[1] ?? "").matchAll(/"([^"]*)"/g)].map((m) => m[1]);
      const names = namesFromNote(note === "(none)" ? "" : note, client, declined);
      return JSON.stringify({ names, why: "Placeholder: from your note. With an AI key he'd look at the photos too.", seen: [] });
    }
    if (request.kind === "question") {
      return JSON.stringify({ photo: "P1", question: "Who is in this photo, and what was happening just before it?", why: "Placeholder question." });
    }
    if (request.kind === "replies") return mockReplies(request.user);
    if (request.kind === "act") return mockPlan(request.user);
    if (request.kind === "bulk") {
      // Offline: each caption cut to its first sentence, so the before/after list has something to show.
      const captions = JSON.parse(request.user.slice(request.user.indexOf("{"))) as Record<string, string>;
      return JSON.stringify(Object.fromEntries(Object.entries(captions).map(([id, text]) => [id, (/^[^.!?]*[.!?]/.exec(text)?.[0] ?? text).trim()])));
    }
    const { project } = request;
    if (!project) throw new Error("A draft request needs a project.");
    if (request.kind === "week") {
      // One plain post per line of THE WEEK, from the shoot's own words, keeping the suggested photos.
      const slots = [...request.user.matchAll(/^(S\d+)\. /gm)].map((m) => m[1]);
      const angles = ["The main post", "A favorite moment", "The details", "The people", "Behind the scenes", "The place", "One last look"];
      const lines = project.notes.map((n) => n.text.trim()).filter(Boolean);
      return JSON.stringify({
        posts: slots.map((slot, index) => ({
          slot,
          angle: angles[index % angles.length],
          caption: index === 0 ? (project.carousel?.postCaption ?? lines[0] ?? project.name) : (lines[index % Math.max(lines.length, 1)] ?? project.name),
        })),
      });
    }

    if (request.revise) {
      // Placeholder revision: marks each part it was asked to rewrite.
      const parts = new Map(listComponents(project, request.kind).map((c) => [c.id, c.text]));
      const revisions: Record<string, unknown> = {};
      for (const id of request.revise) {
        if (id === "slides") {
          revisions.slides = [...project.photos].reverse().slice(0, 8).map((photo, index) => ({
            photo: `P${project.photos.length - index}`,
            caption: photo.description.trim() || "A frame I chose from this day.",
          }));
        } else if (id === "shots") {
          revisions.shots = [...project.photos].reverse().slice(0, 6).map((photo, index) => ({
            photo: `P${project.photos.length - index}`,
            seconds: 2.5,
            text: "",
            voiceover: photo.description.trim(),
          }));
        } else if (id === "cover") {
          revisions.cover = { photo: `P${project.photos.length}`, text: `${project.name} (placeholder revision)` };
        } else if (id === "photos") {
          revisions.photos = project.photos.map((_, i) => `P${project.photos.length - i}`).slice(0, 4);
        } else {
          revisions[id] = `${parts.get(id) ?? ""} (placeholder revision)`.trim();
        }
      }
      return JSON.stringify({ revisions });
    }
    const details = project.details.filter((d) => d.value.trim());
    const notes = project.notes.filter((n) => n.text.trim());
    const detailLine = details
      .map((d) => `${(d.label.trim() || "detail").toLowerCase()}: ${d.value.trim()}`)
      .join("; ");

    if (request.kind === "narrative") {
      const paragraphs = [];
      if (details.length > 0) {
        paragraphs.push({
          text: `Here is what I know for certain about this day (${detailLine}).`,
          basis: details.map((d) => `D${project.details.indexOf(d) + 1}`),
        });
      }
      for (const note of notes) {
        paragraphs.push({
          text: note.text.trim(),
          basis: [`N${project.notes.indexOf(note) + 1}`],
        });
      }
      if (paragraphs.length === 0) {
        paragraphs.push({ text: "I photographed this shoot and these are the frames I chose.", basis: [] });
      }
      return JSON.stringify({ paragraphs });
    }

    const narrative = request.narrative ?? "";
    if (request.kind === "carousel") {
      const count = Math.min(Math.max(project.photos.length, 1), 8);
      return JSON.stringify({
        concept: "A walk through the day in the order it unfolded, using the frames I chose.",
        slides: project.photos.slice(0, count).map((photo, index) => ({
          photo: `P${index + 1}`,
          caption: photo.description.trim() || "A frame I chose from this day.",
        })),
        postCaption: narrative.split(/\n+/)[0] ?? "",
        // Asked for only when the person posts to Pinterest or Google Business Profile.
        ...(request.user.includes('"pinterest":{') ? { pinterest: { title: `Placeholder pin: ${project.name}`, description: narrative.split(/\n+/)[0] ?? "" } } : {}),
        ...(request.user.includes('"google":"') ? { google: `Placeholder update: ${narrative.split(/\n+/)[0] ?? project.name}` } : {}),
      });
    }

    if (request.kind === "reel") {
      return JSON.stringify({
        hook: project.name,
        shots: project.photos.slice(0, 6).map((photo, index, all) => ({
          photo: `P${index + 1}`,
          seconds: 2.5,
          role: index === 0 ? "hook" : index === all.length - 1 ? "loop" : index === 1 ? "setup" : "story",
          text: index === 0 ? project.name : "",
          voiceover: photo.description.trim(),
          camera: ["punch", "push", "panRight", "pull", "drift", "panLeft"][index % 6],
          sound: index === 0 ? "Placeholder: a soft whoosh on the cut" : "",
        })),
        coverPhoto: "P1",
        cover: project.name,
        caption: narrative.split(/\n+/)[0] ?? "",
        music: "Placeholder: a warm, mid-tempo acoustic track.",
      });
    }

    const paragraphs = narrative.split(/\n+/).filter((p) => p.trim());
    const headings = ["## The day", "## What I noticed", "## Looking back", "## One more thing"];
    return JSON.stringify({
      title: project.name,
      ...(project.photos.length ? { photos: project.photos.slice(0, 4).map((_, i) => `P${i + 1}`) } : {}),
      body: paragraphs
        .map((paragraph, index) => `${headings[Math.min(index, headings.length - 1)]}\n\n${paragraph}`)
        .join("\n\n"),
    });
  }
}

/** Placeholder replies: sorts by a few words and writes a short, plain answer. */
function mockReplies(user: string): string {
  const entries = [...user.matchAll(/^R(\d+)\. .*?:\n"(.*)"$/gm)];
  return JSON.stringify({
    replies: entries.map(([, n, text]) => {
      const t = text.toLowerCase();
      const category = /follow|promo|dm us|cheap|crypto|collab/.test(t)
        ? "spam"
        : /book|availab|price|rate|package|cost|hire|date/.test(t)
          ? "lead"
          : /\?/.test(t)
            ? "question"
            : /love|beautiful|amazing|thank|gorgeous|congrat/.test(t)
              ? "thanks"
              : "other";
      const reply = {
        lead: "Thank you for reaching out! I'd love to hear more. What date and place do you have in mind?",
        question: "Great question! I'll send you the details.",
        thanks: "Thank you so much, that means a lot!",
        other: "Thanks for writing!",
        spam: "",
      }[category];
      return { n: Number(n), category, why: `Placeholder: looks like ${category}.`, reply };
    }),
  });
}
