// Stops a secret key from being saved into the code, where everyone who can
// see the repository could use it. Run by `npm run check` and by the Checks
// workflow on every pull request:
//
//   npm run secrets
//
// It looks for the shapes of the keys this app uses, plus the common ones.
// It reads the files as they are now, not old commits. A password with no
// special shape is only caught when it's written next to a name such as
// SOMETHING_SECRET=, so it is a safety net and not a proof.
//
// If it finds a real key: making it private again isn't enough. Replace the
// key with a new one where it came from (Stripe, Supabase...), and keep the
// new one only in .env.local and Vercel's settings. If it's a made-up key in a
// test, make it look made up (short, or with "example" in it).

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";

const KEYS = [
  ["Anthropic key", /sk-ant-[\w-]{30,}/g],
  ["OpenAI key", /\bsk-(?:proj|svcacct|admin)-[\w-]{30,}/g],
  ["ElevenLabs or other secret key", /\bsk_[0-9a-f]{40,}\b/g],
  ["Stripe secret key", /\b[sr]k_(live|test)_[0-9A-Za-z]{20,}/g],
  ["Stripe webhook secret", /\bwhsec_[0-9A-Za-z+/=]{24,}/g],
  ["Supabase secret key", /\bsb_secret_[\w-]{20,}/g],
  ["Supabase service key", /\beyJ[\w-]{10,}\.[\w-]*(?:c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG)[\w-]*\.[\w-]{20,}/g],
  ["Supabase access token", /\bsbp_[0-9a-f]{40}\b/g],
  ["Resend key", /\bre_[0-9A-Za-z]{6,}_[0-9A-Za-z]{16,}/g],
  ["database address with its password", /\bpostgres(?:ql)?:\/\/[^\s:/@]+:(?!\[|<|\$|password@|postgres@)[^\s@]{6,}@/gi],
  ["GitHub token", /\b(gh[pousr]_[0-9A-Za-z]{36,}|github_pat_\w{60,})/g],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/g],
  ["Google key", /\bAIza[\w-]{35}\b/g],
  ["Slack token", /\bxox[abprs]-[\w-]{20,}/g],
  ["Private key", /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----(?:\s|\\n)*(?:[A-Za-z0-9+/=\s]|\\n){100,}/g],
  // Any setting whose name says it's secret, with a real-looking value beside it.
  ["secret setting", /\b\w*(?:SECRET|PRIVATE_KEY|API_KEY|SECRET_KEY|SOCIAL_KEY|DEMO_KEY|TOKEN|PASSWORD|[sS]ecret|[pP]rivateKey|[aA]piKey|[aA]ccessToken)["']?\s*(?:[=:,]|\?\?|: ?string ?=)\s*["'`]?(?=[\w+/=-]*\d)[\w+/=-]{24,}/g],
];
const BIGGEST_BYTES = 2 * 1024 * 1024;

const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
  .split("\0")
  .filter((file) => file && existsSync(file) && statSync(file).isFile() && statSync(file).size < BIGGEST_BYTES);

const found = [];
for (const file of files) {
  const text = readFileSync(file, "utf8");
  for (const [what, shape] of KEYS) {
    for (const match of text.matchAll(shape)) {
      if (/example/i.test(match[0])) continue;
      // The key itself is never printed: the log can be read by others too.
      found.push(`${file}:${text.slice(0, match.index).split("\n").length} looks like a ${what}.`);
    }
  }
}
if (found.length > 0) {
  console.error(`${found.join("\n")}\n\nWhat to do is at the top of scripts/check-secrets.mjs.`);
  process.exit(1);
}
console.log(`No secret keys found in ${files.length} files.`);
