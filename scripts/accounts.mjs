// Manages trial accounts for the hosted version. Accounts are invite-only:
// the app never creates one.
//
//   npm run accounts -- list
//   npm run accounts -- add person@studio.com
//   npm run accounts -- remove person@studio.com
//
// "add" creates a confirmed account without sending any email; tell the
// person to sign in at the site with that address. "remove" asks you to type
// the address again, then deletes the person's photos and their account,
// which also deletes all their projects and settings (database cascade).
//
// Uses SUPABASE_SECRET_KEY from .env.local. Run it only on your own computer.

import readline from "node:readline/promises";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
if (!url || !secret) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local first.");
  process.exit(1);
}
const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const BUCKET = "photos";

async function allUsers() {
  const users = [];
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < 1000) return users;
  }
}

async function findUser(email) {
  return (await allUsers()).find((u) => u.email?.toLowerCase() === email);
}

async function objectPaths(folder, bucket = BUCKET) {
  const paths = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from(bucket).list(folder, { limit: 1000, offset });
    if (error) throw error;
    for (const item of data) {
      const full = `${folder}/${item.name}`;
      if (item.id === null) paths.push(...(await objectPaths(full, bucket)));
      else paths.push(full);
    }
    if (data.length < 1000) return paths;
  }
}

const [command, rawEmail] = process.argv.slice(2);
const email = rawEmail?.trim().toLowerCase();

if (command === "list") {
  for (const u of await allUsers()) {
    console.log(`${u.email}  created ${u.created_at.slice(0, 10)}  last sign-in ${u.last_sign_in_at?.slice(0, 10) ?? "never"}`);
  }
} else if (command === "add" && email) {
  if (await findUser(email)) {
    console.log(`${email} already has an account.`);
  } else {
    const { error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error) throw error;
    console.log(`Added ${email}. They can sign in at the site with this address; no email was sent.`);
  }
} else if (command === "remove" && email) {
  const user = await findUser(email);
  if (!user) {
    console.log(`No account for ${email}.`);
    process.exit(0);
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const typed = (await rl.question(`This permanently deletes ${email}, their projects and their photos. Type the address to confirm: `)).trim().toLowerCase();
  rl.close();
  if (typed !== email) {
    console.log("Not confirmed; nothing was deleted.");
    process.exit(1);
  }
  // Files first: deleting the account does not remove storage objects. The
  // photos bucket holds photos, their originals and the website capture;
  // the kits bucket holds phone post kits.
  const paths = await objectPaths(user.id);
  for (const bucket of [BUCKET, "kits"]) {
    const these = bucket === BUCKET ? paths : await objectPaths(user.id, bucket);
    for (let i = 0; i < these.length; i += 1000) {
      const { error } = await admin.storage.from(bucket).remove(these.slice(i, i + 1000));
      if (error) throw error;
    }
  }
  const left = [...(await objectPaths(user.id)), ...(await objectPaths(user.id, "kits"))];
  if (left.length) throw new Error(`${left.length} files could not be deleted; the account was kept so you can retry.`);
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) throw error;
  console.log(`Deleted ${email}: ${paths.length} photos, the account, and (by cascade) all their projects and settings.`);
  console.log("Supabase may keep copies in its backups for a limited time.");
} else {
  console.log("Usage: npm run accounts -- list | add <email> | remove <email>");
  process.exit(1);
}
