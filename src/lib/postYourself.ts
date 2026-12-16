import { PLACES, type PlaceId } from "./places";
import type { OutputKind } from "./types";

/**
 * "I'll post it myself" (Ryan, 15 Dec: "You download everything, and then
 * how do you upload it? We need to show the user how."). After one save,
 * Companion takes you through each place you ticked, one step at a time,
 * with the step's own button (open the app, copy the caption...) beside it.
 *
 * Pure, so the steps can be tested and fixed in one place when an app
 * moves a button. Checked against each app's help pages in December 2026.
 */

export const STEPS_CHECKED = "December 2026";

export type Device = "phone" | "computer";

/** One place one piece goes: "Instagram post", "TikTok", "Your blog". */
export interface Destination {
  id: string;
  kind: OutputKind;
  place: PlaceId;
  name: string;
  /** What you post there, in a few words. */
  what: string;
  /** Two letters for its badge: never a platform's own artwork. */
  mark: string;
}

const MARK: Record<PlaceId, string> = { instagram: "Ig", facebook: "f", tiktok: "Tk", pinterest: "P", google: "G", website: "W" };

/** What you'll post, in order: every ticked place of every approved piece. */
export function destinations(input: { approved: OutputKind[]; places: Record<OutputKind, PlaceId[]>; slides: number; reelPhotos: number; blogPhotos: number }): Destination[] {
  const out: Destination[] = [];
  const has = (k: OutputKind) => input.approved.includes(k);
  const photos = (n: number) => `${n} ${n === 1 ? "photo" : "photos"}`;
  for (const kind of ["carousel", "reel", "blog"] as const) {
    if (!has(kind)) continue;
    for (const place of input.places[kind]) {
      const placeName = PLACES[kind].find((p) => p.id === place)?.name ?? place;
      let name = placeName;
      let what = "";
      if (kind === "carousel") {
        if (place === "instagram") name = "Instagram post";
        if (place === "instagram" || place === "facebook") what = `${photos(input.slides)} and the caption`;
        else if (place === "pinterest") what = "your best photos, each linked to the blog";
        else if (place === "google") what = "one photo and a short update";
      } else if (kind === "reel") {
        if (place === "instagram") name = "Instagram Reel";
        if (place === "facebook") name = "Facebook Reel";
        what = `the Reel's ${photos(input.reelPhotos)}, its words and caption`;
      } else {
        name = "Your blog";
        what = `the blog's words and its ${photos(input.blogPhotos)}`;
      }
      out.push({ id: `${kind}:${place}`, kind, place, name, what, mark: MARK[place] });
    }
  }
  return out;
}

/** The button a step carries. */
export type StepAction = "open" | "caption" | "order" | "words" | "blog" | "seo" | "alt" | "update" | "pin" | "link";

export interface Step {
  text: string;
  hint?: string;
  action?: StepAction;
}

/** What the steps name: the shoot's folder, and how many of each. */
export interface StepFacts {
  folder: string;
  slides: number;
  reelPhotos: number;
  blogPhotos: number;
}

const range = (n: number) => (n > 1 ? `01 to ${String(n).padStart(2, "0")}` : "01");

/** Each place's steps, on a phone or on a computer. */
export function stepsFor(dest: Pick<Destination, "kind" | "place">, device: Device, f: StepFacts): Step[] {
  const key = `${dest.kind}:${dest.place}`;
  const phone = device === "phone";
  switch (key) {
    case "carousel:instagram":
      return phone
        ? [
            { text: "Open Instagram, tap +, then Post.", action: "open" },
            { text: "Tap the stacked squares to pick more than one.", hint: "It says Select multiple." },
            { text: `Tap the photos in order, 1 to ${f.slides}.`, hint: "They're the newest in Recents. Instagram numbers each one as you tap.", action: "order" },
            { text: "Tap Next. Leave the size as it is.", hint: "They're already the right shape, so nothing gets cut." },
            { text: "Paste the caption.", action: "caption" },
            { text: "Add the extras below if you want them, then tap Share." },
          ]
        : [
            { text: "Go to instagram.com, click Create, then Post.", action: "open" },
            { text: `Click Select from computer. In ${f.folder} › post, pick ${range(f.slides)}.`, hint: "Click the first, then Shift-click the last." },
            { text: "Check the order at the bottom. Drag to fix it if needed.", action: "order" },
            { text: "Pick Original size so nothing is cut. Click Next twice." },
            { text: "Paste the caption.", action: "caption" },
            { text: "Add the extras below, then click Share." },
          ];
    case "carousel:facebook":
      return phone
        ? [
            { text: "Open Facebook and switch to your business Page.", hint: "Your Page reaches clients. Your own profile mostly reaches friends.", action: "open" },
            { text: `Tap Photo, then pick the photos 1 to ${f.slides} in order.`, action: "order" },
            { text: "Tap Next and paste the caption.", action: "caption" },
            { text: "Check it says Public, then tap Post." },
          ]
        : [
            { text: "Open your Page on facebook.com, or Meta Business Suite.", action: "open" },
            { text: `Click Photo/video and pick ${range(f.slides)} from ${f.folder} › post.` },
            { text: "Paste the caption.", action: "caption" },
            { text: "Click Post, or Schedule for later." },
          ];
    case "carousel:pinterest":
      return phone
        ? [
            { text: "Open Pinterest, tap +, then Pin.", action: "open" },
            { text: "Pick photo 1.", hint: "Each photo is its own Pin. Three is plenty." },
            { text: "Paste the title and description.", action: "pin" },
            { text: "Paste the link to your blog post.", hint: "People who tap the Pin land on your blog.", action: "link" },
            { text: "Pick a board, then tap Create." },
          ]
        : [
            { text: "Go to pinterest.com and click Create.", action: "open" },
            { text: `Drag in a few photos from ${f.folder} › post.`, hint: "Each one becomes its own Pin." },
            { text: "Paste the title and description.", action: "pin" },
            { text: "Paste the link to your blog post.", action: "link" },
            { text: "Pick a board, then click Publish." },
          ];
    case "carousel:google":
      return phone
        ? [
            { text: "Open your Business Profile.", hint: "Search your business name on Google, or open Google Maps › You.", action: "open" },
            { text: "Tap Add update." },
            { text: "Add photo 1.", hint: "Google shows one photo best here." },
            { text: "Paste the short update.", action: "update" },
            { text: "Add a Book button with your website link, then tap Post." },
          ]
        : [
            { text: "Open your Business Profile on Google.", action: "open" },
            { text: "Click Add update." },
            { text: `Add 01.jpg from ${f.folder} › post.` },
            { text: "Paste the short update.", action: "update" },
            { text: "Add a Book button with your website link. Click Post." },
          ];
    case "reel:instagram":
      return phone
        ? [
            { text: "Open Instagram, tap +, then Reel.", action: "open" },
            { text: `Tap the Reel's photos in order, 1 to ${f.reelPhotos}.`, hint: "They're the newest in Recents.", action: "order" },
            { text: "Tap Next. Add a song with the music note.", hint: "Songs can only be added inside Instagram." },
            { text: "Tap Aa and type the words for each photo.", hint: "I'll copy them for you, one line per photo.", action: "words" },
            { text: "Tap Next, then Edit cover, and pick the first photo." },
            { text: "Paste the caption, then tap Share.", action: "caption" },
          ]
        : [
            { text: "Reels are made in the Instagram app.", hint: "Save the Reel's photos to your phone, then switch to On your phone above." },
            { text: `They're in ${f.folder} › reel, numbered in order.` },
          ];
    case "reel:facebook":
      return phone
        ? [
            { text: "Open Facebook, switch to your Page, then tap Reel.", action: "open" },
            { text: `Pick the Reel's photos in order, 1 to ${f.reelPhotos}.`, action: "order" },
            { text: "Add music and the words for each photo.", action: "words" },
            { text: "Paste the caption, then tap Share.", action: "caption" },
          ]
        : [
            { text: "Reels are made in the Facebook app.", hint: "Save the Reel's photos to your phone, then switch to On your phone above." },
            { text: `They're in ${f.folder} › reel, numbered in order.` },
          ];
    case "reel:tiktok":
      return phone
        ? [
            { text: "Open TikTok and tap +.", action: "open" },
            { text: `Tap Upload and pick the Reel's photos in order, 1 to ${f.reelPhotos}.`, action: "order" },
            { text: "Tap Add sound to pick a song, then Next." },
            { text: "Tap Text and add the words for each photo.", action: "words" },
            { text: "Paste the caption.", action: "caption" },
            { text: "Set who can watch to Everyone, then tap Post." },
          ]
        : [
            { text: "Go to TikTok Studio and click Upload.", action: "open" },
            { text: `Pick the photos from ${f.folder} › reel, in order.`, hint: "Photos post as a slideshow. Sounds are easier to add on your phone." },
            { text: "Paste the caption.", action: "caption" },
            { text: "Check who can watch, then click Post." },
          ];
    default:
      // The blog, on your own website.
      return phone
        ? [
            { text: "It's easier on a computer.", hint: "Open this shoot there and press Post or download." },
            { text: "Or open your website's app and start a new post." },
            { text: "Paste the blog.", action: "blog" },
            { text: "Add the photos where it says Photo 1, Photo 2 and so on." },
            { text: "Paste the search title and description, then publish.", action: "seo" },
          ]
        : [
            { text: "Open your website and start a new post.", hint: "WordPress: Posts › Add new. Squarespace: Blog › +. Wix: Blog › Create new post." },
            { text: "Paste the blog.", hint: "Headings and paragraphs come with it.", action: "blog" },
            { text: `Add the photos from ${f.folder} › blog where it says Photo 1, Photo 2 and so on.` },
            { text: "Paste the alt text for each photo.", action: "alt" },
            { text: "Paste the search title and description into the post's search (SEO) settings. Publish.", action: "seo" },
          ];
  }
}

/** Things only that app can set, to remember while you're there. */
export function onlyThere(dest: Pick<Destination, "kind" | "place">): { name: string; hint: string }[] {
  switch (`${dest.kind}:${dest.place}`) {
    case "carousel:instagram":
      return [
        { name: "Tag the people", hint: "Ask them first." },
        { name: "Location", hint: "Helps people nearby find you." },
        { name: "Alt text", hint: "Advanced settings › Accessibility." },
        { name: "Collaborators", hint: "Up to 3. It shows on their accounts too, like a venue's." },
        { name: "Grid crop", hint: "Your profile shows a 3:4 crop. Check it after." },
      ];
    case "reel:instagram":
      return [
        { name: "Song", hint: "Only on your phone." },
        { name: "Cover", hint: "Shows on your profile grid." },
        { name: "Share to Facebook", hint: "Leave it on if you post there too." },
      ];
    case "reel:tiktok":
      return [
        { name: "Sound", hint: "Pick one that's trending, at a low volume." },
        { name: "Who can watch", hint: "Everyone, so new people see it." },
        { name: "Content disclosure", hint: "Turn it on if a brand paid you." },
      ];
    case "carousel:facebook":
    case "reel:facebook":
      return [{ name: "Your Page, not your profile", hint: "Clients follow your Page." }, { name: "Tags", hint: "Tag the venue's Page if they're on Facebook." }];
    case "carousel:google":
      return [{ name: "Book button", hint: "Links straight to your booking page." }];
    case "carousel:pinterest":
      return [{ name: "Board", hint: "One board per kind of shoot works best." }];
    case "blog:website":
      return [{ name: "Featured photo", hint: "The one shared when someone links to it." }, { name: "Category", hint: "Engagements, weddings..." }];
    default:
      return [];
  }
}

/** Where "Open" goes for each place. */
export function openLink(dest: Pick<Destination, "kind" | "place">, device: Device): string | null {
  const phone = device === "phone";
  switch (dest.place) {
    case "instagram":
      return "https://www.instagram.com/";
    case "facebook":
      return phone ? "https://www.facebook.com/" : "https://business.facebook.com/";
    case "tiktok":
      return phone ? "https://www.tiktok.com/" : "https://www.tiktok.com/tiktokstudio/upload";
    case "pinterest":
      return phone ? "https://www.pinterest.com/" : "https://www.pinterest.com/pin-creation-tool/";
    case "google":
      return "https://business.google.com/";
    default:
      return null;
  }
}

/** The words for each photo of the Reel, one line each, to paste as you go. */
export function reelWords(shots: { text: string }[]): string {
  return shots
    .map((s, i) => (s.text.trim() ? `${i + 1}. ${s.text.trim()}` : ""))
    .filter(Boolean)
    .join("\n");
}

/** A file or folder name that works on every computer: "City Hall engagement". */
export function safeName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60).replace(/[. ]+$/, "");
  return clean || "Your shoot";
}

/** "01.jpg" */
export const numbered = (index: number, ext = "jpg") => `${String(index + 1).padStart(2, "0")}.${ext}`;
