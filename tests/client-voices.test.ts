import { describe, expect, it } from "vitest";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { addClientVoice, listClientVoices, whoseAccountSection } from "@/lib/clientVoices";
import { listCreators } from "@/lib/creators";
import { createShoot } from "@/lib/newShoot";
import { applyPatch, generateDraft } from "@/lib/service";
import { addPhoto } from "@/lib/store";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

/** Client voices (Studio, lib/clientVoices.ts). Locally the app is Studio, with room for 25. */

function scripted(seen: AIRequest[]): AIProvider {
  return {
    name: "scripted",
    async complete(request) {
      seen.push(request);
      return JSON.stringify({ paragraphs: [{ text: "The new menu, plated at golden hour.", basis: ["N1"] }] });
    },
  };
}

describe("client voices", () => {
  useTempDataDir();

  it("are real (not fictional) voices of their own, found again by name", async () => {
    const first = await addClientVoice("  Juniper  & Vale ");
    expect(first).toMatchObject({ name: "Juniper & Vale", client: true, fictional: false });
    expect(await addClientVoice("juniper & vale")).toEqual(first);
    expect((await listCreators()).map((c) => c.id)).toEqual(["studio", first.id]);
    await expect(addClientVoice("   ")).rejects.toThrow(/name/);
  });

  it("stop at the plan's number, and say how to make room", async () => {
    for (let i = 0; i < 25; i++) await addClientVoice(`Client ${i}`);
    await expect(addClientVoice("One more")).rejects.toMatchObject({ code: "CLIENT_VOICE_LIMIT" });
    expect(await listClientVoices()).toHaveLength(25);
  });

  it("tell the AI the posts go on the client's own accounts, and leave your own voice's requests as they were", async () => {
    const voice = await addClientVoice("Ember Bakery");
    expect(await whoseAccountSection("studio")).toBe("");
    expect(await whoseAccountSection(voice.id)).toMatch(/^WHOSE ACCOUNT: These posts go on Ember Bakery's own accounts/);

    const seen: AIRequest[] = [];
    const shoot = await createShoot({ name: "Menu launch", creatorId: voice.id, plan: "studio" });
    await addPhoto(shoot.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "menu.jpg" });
    await applyPatch(shoot.id, { notes: [{ text: "New autumn menu." }] });
    await generateDraft(shoot.id, "narrative", { provider: scripted(seen), voice: null });
    expect(JSON.stringify(seen[0])).toContain("WHOSE ACCOUNT: These posts go on Ember Bakery");

    const mine = await createShoot({ name: "My wedding", plan: "studio" });
    await addPhoto(mine.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" });
    await applyPatch(mine.id, { notes: [{ text: "Rain stopped." }] });
    await generateDraft(mine.id, "narrative", { provider: scripted(seen), voice: null });
    expect(JSON.stringify(seen[1])).not.toContain("WHOSE ACCOUNT");
  });
});
