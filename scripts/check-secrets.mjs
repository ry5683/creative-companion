// Stops a secret key from being saved into the code, where everyone who can
// see the repository could use it. Run by `npm run check` and by the Checks
// workflow on every pull request:
//
//   npm run secrets
//
// It looks for the shapes of the keys this app uses, plus the common ones.
// It reads the files as they are now, not old commits, and can't recognize a
// password that has no special shape, so it is a safety net and not a proof.
//
// If it finds a real key: making it private again isn't enough. Replace the
// key with a new one where it came from (Stripe, Supabase...), and keep the
// new one only in .env.local and Vercel's settings. If it's a made-up key in a
// test, make it look made up (short, or with "example" in it).

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";

const KEYS = [
  ["Anthropic key", /sk-ant-[\w-]{30,}/],
  ["ElevenLabs or other secret key", /\bsk_[0-9a-f]{40,}\b/],
  ["Stripe secret key", /\b[sr]k_(live|test)_[0-9A-Za-z]{20,}/],
  ["Stripe webhook secret", /\bwhsec_[0-9A-Za-z+/=]{24,}/],
  ["Supabase secret key", /\bsb_secret_[\w-]{20,}/],
  ["Supabase service key", /\beyJ[\w-]{10,}\.[\w-]*(?:c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG)[\w-]*\.[\w-]{20,}/],
  ["GitHub token", /\b(gh[pousr]_[0-9A-Za-z]{36,}|github_pat_\w{60,})/],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["Google key", /\bAIza[\w-]{35}\b/],
  ["Slack token", /\bxox[abprs]-[\w-]{20,}/],
  ["Private key", /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----\s*[A-Za-z0-9+/=\s]{100,}/],
];
const BIGGEST_BYTES = 2 * 1024 * 1024;

const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
  .split("\0")
  .filter((file) => file && existsSync(file) && statSync(file).isFile() && statSync(file).size < BIGGEST_BYTES);

const found = [];
for (const file of files) {
  const text = readFileSync(file, "utf8");
  for (const [what, shape] of KEYS) {
    const match = shape.exec(text);
    // The key itself is never printed: the log can be read by others too.
    if (match && !/example/i.test(match[0])) found.push(`${file}:${text.slice(0, match.index).split("\n").length} looks like a ${what}.`);
  }
}
if (found.length > 0) {
  console.error(`${found.join("\n")}\n\nWhat to do is at the top of scripts/check-secrets.mjs.`);
  process.exit(1);
}
console.log(`No secret keys found in ${files.length} files.`);
