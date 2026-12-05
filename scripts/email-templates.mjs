/**
 * The sign-in emails Supabase sends, in the app's look (src/lib/email-design.ts).
 *
 *   npm run emails:build   writes docs/email-templates/*.html and the mark
 *                          PNGs in public/email/ (run after changing the design)
 *   npm run emails:push    puts every template and subject live in the
 *                          Supabase project, through the Management API
 *
 * emails:push needs, in .env.local:
 * - NEXT_PUBLIC_SUPABASE_URL (already there): the project to update.
 * - SUPABASE_ACCESS_TOKEN: a personal access token from
 *   https://supabase.com/dashboard/account/tokens. It can change the whole
 *   project: keep it on your own computer, never on Vercel.
 * It shows what will change and asks before sending anything.
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { AUTH_TEMPLATES } from "../src/lib/email-design.ts";
import { markSvg, CINEMA, INK, CREAM } from "../src/lib/mark.ts";

const root = path.resolve(import.meta.dirname, "..");
const docs = path.join(root, "docs/email-templates");
const MARK_PX = 56 * 3;

async function build() {
  await mkdir(docs, { recursive: true });
  for (const t of AUTH_TEMPLATES) await writeFile(path.join(docs, t.file), t.html);
  const { default: sharp } = await import("sharp");
  await mkdir(path.join(root, "public/email"), { recursive: true });
  for (const [file, idea] of [["mark.png", INK], ["mark-dark.png", CREAM]]) {
    const svg = markSvg({ you: CINEMA.you, companion: CINEMA.companion, idea });
    await sharp(Buffer.from(svg), { density: (72 * MARK_PX) / 100 })
      .resize(MARK_PX, MARK_PX)
      .png({ compressionLevel: 9 })
      .toFile(path.join(root, "public/email", file));
  }
  console.log(`Wrote ${AUTH_TEMPLATES.length} templates to docs/email-templates/ and the mark to public/email/.`);
}

function projectRef() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const host = url ? new URL(url).hostname : "";
  const ref = host.endsWith(".supabase.co") ? host.split(".")[0] : "";
  if (!ref) throw new Error("NEXT_PUBLIC_SUPABASE_URL in .env.local should be https://<project>.supabase.co");
  return ref;
}

async function push() {
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!token) {
    console.error("Add SUPABASE_ACCESS_TOKEN to .env.local first (https://supabase.com/dashboard/account/tokens).");
    process.exit(1);
  }
  const ref = projectRef();
  const api = `https://api.supabase.com/v1/projects/${ref}/config/auth`;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  // Send what is committed, so the live emails always match a reviewed file.
  const body = {};
  for (const t of AUTH_TEMPLATES) {
    const html = await readFile(path.join(docs, t.file), "utf8");
    if (html !== t.html) throw new Error(`docs/email-templates/${t.file} is out of date: run npm run emails:build first.`);
    body[`mailer_subjects_${t.apiKey}`] = t.subject;
    body[`mailer_templates_${t.apiKey}_content`] = html;
  }

  const current = await fetch(api, { headers });
  if (!current.ok) throw new Error(`Supabase refused to read the project's auth settings: ${current.status}`);
  const now = await current.json();
  const changed = AUTH_TEMPLATES.filter(
    (t) => now[`mailer_subjects_${t.apiKey}`] !== t.subject || now[`mailer_templates_${t.apiKey}_content`] !== body[`mailer_templates_${t.apiKey}_content`],
  );
  if (!changed.length) {
    console.log("Every email template is already live. Nothing to change.");
    return;
  }
  console.log(`Project ${ref}: these emails will change:`);
  for (const t of changed) console.log(`  - ${t.dashboardName}: "${t.subject}"`);
  if (!process.argv.includes("--yes")) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question("Put them live? (y/N) ");
    rl.close();
    if (!/^y(es)?$/i.test(answer.trim())) return console.log("Nothing changed.");
  }
  const done = await fetch(api, { method: "PATCH", headers, body: JSON.stringify(body) });
  if (!done.ok) throw new Error(`Supabase refused the update: ${done.status} ${await done.text()}`);
  console.log("Done. Send yourself a sign-in link to see it.");
}

const command = process.argv[2];
if (command === "build") await build();
else if (command === "push") await push();
else {
  console.error("Use: node scripts/email-templates.mjs build | push [--yes]");
  process.exit(1);
}
