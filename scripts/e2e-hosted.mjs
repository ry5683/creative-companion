// End-to-end isolation check of a running hosted app against the real
// Supabase project. Creates two throwaway accounts (no email is sent), signs
// each in through /auth/confirm with a real sign-in link, checks that
// neither can reach the other's projects or photos and that signed-out,
// tampered, cross-site and signed-out-then-replayed requests are refused,
// then deletes both accounts and their photos.
//
//   CC_STORAGE=supabase npx next start -H 127.0.0.1 -p 3921   (after npm run build)
//   CC_E2E_BASE=http://127.0.0.1:3921 npm run e2e:hosted
//
// For a deployed site, set CC_E2E_BASE to its address. Uses the secret key
// from .env.local only to create and delete the test accounts.

import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

const BASE = process.env.CC_E2E_BASE ?? "http://127.0.0.1:3921";
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const results = [];
const check = (name, ok, detail = "") => results.push([ok ? "PASS" : "FAIL", name, detail]);

/** A cookie-keeping client, like one browser. */
class Browser {
  jar = new Map();
  async fetch(path, init = {}) {
    const headers = new Headers(init.headers);
    if (this.jar.size) headers.set("cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "));
    const r = await fetch(new URL(path, BASE), { ...init, headers, redirect: "manual" });
    for (const c of r.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(";");
      const i = pair.indexOf("=");
      const k = pair.slice(0, i).trim();
      const v = pair.slice(i + 1);
      if (!v || attrs.some((a) => /max-age=0/i.test(a) || /expires=thu, 01 jan 1970/i.test(a))) this.jar.delete(k);
      else this.jar.set(k, v);
    }
    return r;
  }
  json(path, method, body) {
    return this.fetch(path, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) });
  }
}

const users = [];
async function signIn(label) {
  const email = `cc-e2e-${label}-${randomUUID().slice(0, 8)}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (error) throw error;
  users.push(data.user.id);
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (link.error) throw link.error;
  const b = new Browser();
  b.email = email;
  b.id = data.user.id;
  const r = await b.fetch(`/auth/confirm?token_hash=${link.data.properties.hashed_token}&type=magiclink&next=//evil.example`);
  const loc = new URL(r.headers.get("location") ?? "x:", BASE);
  check(`${label}: sign-in link sets a session, same host, no off-site redirect`, r.status === 303 && loc.href === new URL("/", BASE).href && b.jar.size > 0, `${r.status} ${r.headers.get("location")}`);
  const home = await b.fetch(r.headers.get("location"));
  const me = await (await b.fetch("/api/auth/me")).json();
  check(`${label}: following the redirect, the session works`, home.status === 200 && me.email === email);
  const reuse = await new Browser().fetch(`/auth/confirm?token_hash=${link.data.properties.hashed_token}&type=magiclink`);
  check(`${label}: a used link is refused`, reuse.status === 303 && reuse.headers.get("location") === "/sign-in?error=link");
  return b;
}

try {
  const a = await signIn("a");
  const b = await signIn("b");
  const id = (await (await a.json("/api/projects", "POST", { name: "Alice and Sam" })).json()).project.id;
  const form = new FormData();
  form.append("photo", new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" }), "a.jpg");
  const up = await a.fetch(`/api/projects/${id}/photos`, { method: "POST", body: form });
  const photoId = (await up.json()).project?.photos?.[0]?.id;
  check("owner uploads and reads a photo", up.status === 201 && (await a.fetch(`/api/projects/${id}/photos/${photoId}`)).status === 200);
  check("other user's list is empty", ((await (await b.fetch("/api/projects")).json()).projects ?? [1]).length === 0);
  check("other user: project 404", (await b.fetch(`/api/projects/${id}`)).status === 404);
  check("other user: photo 404", (await b.fetch(`/api/projects/${id}/photos/${photoId}`)).status === 404);
  check("other user: rename 404", (await b.json(`/api/projects/${id}`, "PATCH", { name: "Hacked" })).status === 404);
  check("other user: delete photo 404", (await b.fetch(`/api/projects/${id}/photos/${photoId}`, { method: "DELETE" })).status === 404);
  check("other user: delete project 404", (await b.fetch(`/api/projects/${id}`, { method: "DELETE" })).status === 404);
  const still = await a.fetch(`/api/projects/${id}`);
  check("owner's project and photo untouched", still.status === 200 && (await still.json()).project.name === "Alice and Sam" && (await a.fetch(`/api/projects/${id}/photos/${photoId}`)).status === 200);
  const anon = new Browser();
  check("signed out: list, project, photo all 401", (await anon.fetch("/api/projects")).status === 401 && (await anon.fetch(`/api/projects/${id}`)).status === 401 && (await anon.fetch(`/api/projects/${id}/photos/${photoId}`)).status === 401);
  const forged = new Browser();
  forged.jar = new Map([...a.jar].map(([k, v]) => [k, v.slice(0, -6) + "AAAAAA"]));
  check("tampered session cookie 401", (await forged.fetch("/api/projects")).status === 401);
  check("cross-site request 403 even with a session", (await a.fetch("/api/projects", { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: "{}" })).status === 403);
  const del = await a.fetch(`/api/projects/${id}`, { method: "DELETE" });
  const objs = (await admin.storage.from("photos").list(`${a.id}/uploads/${id}`)).data ?? [];
  check("owner deletes project: gone, photos removed from storage", del.status === 200 && (await a.fetch(`/api/projects/${id}`)).status === 404 && objs.length === 0);
  const stolen = new Map(a.jar);
  check("sign-out", (await a.fetch("/api/auth/sign-out", { method: "POST" })).status === 200 && (await a.fetch("/api/projects")).status === 401);
  const replay = new Browser();
  replay.jar = stolen;
  check("old cookie dead after sign-out", (await replay.fetch("/api/projects")).status === 401);
  check("other user still signed in", (await b.fetch("/api/projects")).status === 200);
  check("bogus link refused", (await new Browser().fetch("/auth/confirm?token_hash=nonsense&type=magiclink")).headers.get("location") === "/sign-in?error=link");
  const settings = await (await b.fetch("/api/settings")).json();
  check("settings report the hosted version", settings.hosted === true && settings.transcription?.active !== "whisper", JSON.stringify(settings.transcription));
  const privacy = await new Browser().fetch("/privacy");
  const privacyText = privacy.status === 200 ? await privacy.text() : "";
  check("privacy page loads and does not claim zero retention", privacyText.includes("How your data is handled") && privacyText.includes("This is not zero retention"));
  const page = await new Browser().fetch("/sign-in");
  check("sign-in page loads", page.status === 200 && (await page.text()).includes("Email me a sign-in link"));
} finally {
  for (const uid of users) {
    const { data } = await admin.storage.from("photos").list(`${uid}/uploads`);
    for (const f of data ?? []) {
      const files = (await admin.storage.from("photos").list(`${uid}/uploads/${f.name}`)).data ?? [];
      if (files.length) await admin.storage.from("photos").remove(files.map((x) => `${uid}/uploads/${f.name}/${x.name}`));
    }
    await admin.auth.admin.deleteUser(uid);
  }
  for (const [s, n, d] of results) console.log(s, n, d ? `(${d})` : "");
  const passed = results.filter((r) => r[0] === "PASS").length;
  console.log(`${passed}/${results.length} passed; test accounts removed.`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
}
