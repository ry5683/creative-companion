import webpush from "web-push";
import { emailPerson } from "../email";
import { isPublicHttps } from "../publicAddress";
import { escapeHtml, renderEmail, type EmailBlock } from "../email-design";
import { CHANNEL_LABELS } from "./accounts";
import { apnsKeys, isAppleDevice, sendToApple } from "./apns";
import type { PostRecord, PushDevice, ReadyPost, WorkerStore } from "./store";

/**
 * Telling people a planned post is ready for them: a notification on each
 * device that asked for them (Web Push, docs/publishing.md, or Apple's push
 * service for the iPhone app, apns.ts) and an email.
 * Each carries a preview (the first photo where the device or mail app can
 * show one, and the start of the words) and opens the post on the Calendar,
 * where "Post it" sends it, or where a by-hand post's photos and words wait.
 *
 * Server only. Nothing here ever throws: a notification that can't be sent
 * is logged, and the post still waits on the Calendar.
 */

/** What to say for one person's ready posts. Pure, for tests. */
export interface ReadyMessage {
  title: string;
  body: string;
  /** Where the notification and the email's button go, relative to the site. */
  path: string;
  /** The first photo, when it has a link a device or mail app can load. */
  image: string | null;
  /** One notification per post: a newer one for the same post replaces it. */
  tag: string;
}

const snippet = (text: string, max: number) => {
  const flat = text.trim().replace(/\s+/g, " ");
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};

const where = (post: Pick<PostRecord, "platform">) => CHANNEL_LABELS[post.platform];

export function readyMessage(posts: Pick<PostRecord, "id" | "platform" | "mode" | "body" | "projectName" | "media">[]): ReadyMessage {
  const first = posts[0];
  const image = first.media.find((m) => m.url?.startsWith("https://"))?.url ?? null;
  if (posts.length === 1) {
    const words = first.body.trim() ? snippet(first.body, 140) : "Photos only, no words.";
    return first.mode === "hand"
      ? {
          title: `Time to post on ${where(first)}`,
          body: `Your photos and words from ${first.projectName || "your shoot"} are ready to post. ${words}`,
          path: `/calendar?ready=${first.id}#ready`,
          image,
          tag: `ready-${first.id}`,
        }
      : {
          title: `Ready to post on ${where(first)}`,
          body: `${words} Tap to see it and press Post it.`,
          path: `/calendar?ready=${first.id}#ready`,
          image,
          tag: `ready-${first.id}`,
        };
  }
  const names = [...new Set(posts.map(where))];
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  return {
    title: `${posts.length} posts are ready for you`,
    body: `For ${list}. Tap to see them and post.`,
    path: "/calendar#ready",
    image,
    tag: `ready-${posts.map((p) => p.id).join("-").slice(0, 120)}`,
  };
}

/** The ready email: the preview of each post, with a button to the Calendar. Pure, for tests. */
export function readyEmail(posts: Pick<PostRecord, "id" | "platform" | "mode" | "body" | "projectName" | "media">[], site: string) {
  const message = readyMessage(posts);
  const link = `${site}${message.path}`;
  const asks = posts.some((p) => p.mode === "ask");
  const blocks: EmailBlock[] = [];
  for (const post of posts.slice(0, 5)) {
    const photo = post.media.find((m) => m.url?.startsWith("https://"))?.url;
    if (photo) blocks.push({ kind: "image", src: photo, alt: `The first photo for ${where(post)}` });
    const words = post.body.trim() ? escapeHtml(post.body.trim()).replace(/\n/g, "<br>") : "<em>Photos only, no words.</em>";
    blocks.push({ kind: "panel", html: `<b>${escapeHtml(where(post))}</b>${post.mode === "hand" ? " · post it yourself" : ""}<br>${words}` });
  }
  if (posts.length > 5) blocks.push({ kind: "text", html: `And ${posts.length - 5} more on your Calendar.` });
  blocks.push({ kind: "button", label: asks ? "See it and post" : "Get the photos and words", href: link });
  blocks.push({ kind: "fallback", href: link });
  const html = renderEmail({
    title: escapeHtml(message.title),
    preheader: escapeHtml(message.body),
    heading: escapeHtml(message.title),
    tagline: escapeHtml(posts[0].projectName || ""),
    blocks,
    footnote: asks
      ? "You planned this to ask you first. Nothing goes out until you press Post it."
      : "You planned this post for this time. The app can't post here for you, so it's ready for you to post.",
    site,
  });
  const text = [
    message.title,
    "",
    ...posts.flatMap((p) => [`${where(p)}${p.mode === "hand" ? " (post it yourself)" : ""}:`, p.body.trim() || "Photos only, no words.", ""]),
    asks ? `See it and press Post it: ${link}` : `Get the photos and words: ${link}`,
    "",
    asks ? "Nothing goes out until you press Post it." : "",
  ].join("\n");
  return { subject: message.title, text, html };
}

/** The keys this server signs notifications with (Web Push's VAPID), or null when they aren't set. */
export function pushKeys(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = process.env.CC_PUSH_PUBLIC_KEY?.trim();
  const privateKey = process.env.CC_PUSH_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  const site = process.env.CC_SITE_URL?.trim().replace(/\/+$/, "");
  const founder = process.env.CC_FOUNDER_EMAIL?.trim();
  const subject = process.env.CC_PUSH_SUBJECT?.trim() || (founder ? `mailto:${founder}` : site?.startsWith("https://") ? site : "mailto:hello@creative-companion.app");
  return { publicKey, privateKey, subject };
}

/** Sends one notification to one device. "gone" when the browser says the device no longer takes them. */
async function push(device: PushDevice, message: ReadyMessage, keys: NonNullable<ReturnType<typeof pushKeys>>): Promise<"sent" | "gone" | "failed"> {
  // Checked again here: a device can be saved to the database without the app's own check (saveDevice).
  if (!isPublicHttps(device.endpoint)) return "gone";
  try {
    await webpush.sendNotification(
      { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
      JSON.stringify({ title: message.title, body: message.body, url: message.path, image: message.image, tag: message.tag }),
      // A ready post still matters hours later, but not the next day.
      { vapidDetails: keys, TTL: 6 * 3600, urgency: "high", timeout: 5000 },
    );
    return "sent";
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return "gone";
    console.error(`[notify] push failed: ${status ?? (error as Error).name}`);
    return "failed";
  }
}

/**
 * Tells each person about their posts that just became ready: one
 * notification per device and one email per person, for every run.
 * Returns how many people were reached.
 */
export async function notifyReady(ready: ReadyPost[], worker: Pick<WorkerStore, "forgetDevice">): Promise<{ people: number; pushes: number; emails: number }> {
  const byPerson = new Map<string, ReadyPost[]>();
  for (const item of ready) {
    const key = item.userId ?? "local";
    byPerson.set(key, [...(byPerson.get(key) ?? []), item]);
  }
  const keys = pushKeys();
  const appleKeys = apnsKeys();
  const site = process.env.CC_SITE_URL?.trim().replace(/\/+$/, "") ?? "";
  const tally = { people: 0, pushes: 0, emails: 0 };
  for (const items of byPerson.values()) {
    const posts = items.map((i) => i.post).sort((a, b) => a.publishAt.localeCompare(b.publishAt));
    const message = readyMessage(posts);
    let reached = false;
    for (const device of items[0].devices) {
      const result = isAppleDevice(device.endpoint)
        ? appleKeys && (await sendToApple(device.endpoint, message, appleKeys))
        : keys && (await push(device, message, keys));
      if (result === "sent") {
        tally.pushes++;
        reached = true;
      }
      if (result === "gone") await worker.forgetDevice(device.endpoint).catch(() => undefined);
    }
    const email = items[0].email;
    if (email && site.startsWith("https://") && (await emailPerson(email, readyEmail(posts, site)))) {
      tally.emails++;
      reached = true;
    }
    if (reached) tally.people++;
  }
  return tally;
}
