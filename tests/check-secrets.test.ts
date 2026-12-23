import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = path.resolve(import.meta.dirname, "../scripts/check-secrets.mjs");
const letters = (count: number) => "aB3dE5gH7jK9".repeat(10).slice(0, count);
const hex = (count: number) => "0f1e2d3c4b5a".repeat(10).slice(0, count);

/** Made-up keys in the real shapes, put together here so this file doesn't contain one. */
const KEYS: Record<string, string> = {
  Anthropic: `sk-ant-${"api03-"}${letters(40)}`,
  OpenAI: `sk-${"proj-"}${letters(40)}`,
  ElevenLabs: `sk_${hex(48)}`,
  Stripe: `rk_${"live_"}${letters(30)}`,
  "Stripe webhook": `whsec_${letters(32)}`,
  Supabase: `sb_${"secret_"}${letters(30)}`,
  "Supabase access": `sbp_${hex(40)}`,
  Resend: `re_${letters(8)}_${letters(24)}`,
  Database: `postgresql://postgres.abc:${letters(16)}@db.host.com:5432/postgres`,
  GitHub: `ghp_${letters(36)}`,
  "private key on one line": `-----BEGIN ${"PRIVATE KEY"}-----\\n${letters(110)}\\n-----END`,
  "key with no shape of its own": `CC_PUSH_PRIVATE_KEY=${letters(43)}`,
  "key as a fallback in code": `process.env.CC_DEMO_KEY ?? "${letters(43)}"`,
  "key with a type beside it": `const API_KEY: string = "${letters(43)}"`,
  "key under a code-style name": `clientSecret: "${letters(30)}"`,
  "database password": `SUPABASE_DB_PASSWORD=${letters(24)}`,
};

describe("the check for leaked keys", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "cc-secrets-"));
    execFileSync("git", ["init", "-q"], { cwd: dir });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const check = (text: string) => {
    writeFileSync(path.join(dir, "notes.txt"), text);
    return spawnSync("node", [SCRIPT], { cwd: dir, encoding: "utf8" });
  };

  it.each(Object.entries(KEYS))("catches a key: %s", (_, key) => {
    const result = check(`first line\n${key}\n`);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("notes.txt:2");
    expect(result.stderr).not.toContain(key);
  });

  it("isn't satisfied by a made-up key earlier in the same file", () => {
    expect(check(`sk-ant-example-${letters(40)}\n${KEYS.Anthropic}`).status).toBe(1);
  });

  it("leaves settings without a value alone", () => {
    expect(check("ANTHROPIC_API_KEY=\nSUPABASE_SECRET_KEY=your-key-here\nprocess.env.STRIPE_SECRET_KEY\n").status).toBe(0);
  });
});
