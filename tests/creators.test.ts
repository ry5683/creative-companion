import path from "node:path";
import { describe, expect, it } from "vitest";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { MockProvider } from "@/lib/ai/mock";
import { activeProfile, getBrandVoice } from "@/lib/brandVoice";
import { DEFAULT_CREATOR_ID, createCreator, getCreator, listCreators } from "@/lib/creators";
import { applyPatch, generateDraft } from "@/lib/service";
import { createProject, dataDir, listProjects, writeJsonAtomic } from "@/lib/store";
import type { VoiceProfile } from "@/lib/types";
import { useTempDataDir } from "./helpers";

const mock = new MockProvider();

const profile = (tone: string): VoiceProfile => ({
  tone,
  vocabulary: "",
  sentences: "",
  storytelling: "",
  avoid: "",
  blog: { conventions: "", openings: "", closings: "" },
  caption: { conventions: "", openings: "", closings: "" },
});

describe("creators", () => {
  useTempDataDir();

  it("always has the default creator, which owns projects made before creators existed", async () => {
    expect((await listCreators()).map((c) => c.id)).toEqual([DEFAULT_CREATOR_ID]);
    const project = await createProject("Older project");
    expect(project.creatorId).toBeUndefined();
    expect((await listProjects())[0].creatorId).toBe(DEFAULT_CREATOR_ID);
  });

  it("creates fictional creators, each with their own brand voice", async () => {
    const juniper = await createCreator({ name: "Juniper & Vale", fictional: true });
    expect(await getCreator(juniper.id)).toMatchObject({ name: "Juniper & Vale", fictional: true });
    await expect(getCreator("../studio")).rejects.toMatchObject({ code: "NOT_FOUND" });

    // The default creator keeps the original studio.json.
    await writeJsonAtomic(path.join(dataDir(), "studio.json"), { samples: [], profile: profile("Studio tone."), generated: null, approved: true, generatedAt: null, provider: "mock" });
    expect(await activeProfile(juniper.id)).toBeNull();
    expect((await getBrandVoice()).profile?.tone).toBe("Studio tone.");

    await writeJsonAtomic(path.join(dataDir(), "creators", juniper.id, "voice.json"), { samples: [], profile: profile("Juniper tone."), generated: null, approved: true, generatedAt: null, provider: "mock" });
    const seen: AIRequest[] = [];
    const recording: AIProvider = { name: "recording", complete: async (r) => (seen.push(r), mock.complete(r)) };
    const project = await createProject("Ana and Theo", juniper.id);
    await applyPatch(project.id, { notes: [{ text: "It rained, then it stopped." }] });
    await generateDraft(project.id, "narrative", { provider: recording });
    expect(seen[0].user).toContain("Juniper tone.");
    expect(seen[0].user).not.toContain("Studio tone.");
  });
});

describe("adding creators through the app (tester build)", () => {
  useTempDataDir();

  const post = () =>
    import("@/app/api/creators/route").then(({ POST }) =>
      POST(new Request("http://localhost/api/creators", { method: "POST", body: JSON.stringify({ name: "Juniper & Vale" }) })),
    );

  it("is refused unless CC_TESTING_TOOLS is on", async () => {
    delete process.env.CC_TESTING_TOOLS;
    const refused = await post();
    expect(refused.status).toBe(403);
    expect((await refused.json()).error.code).toBe("TESTING_TOOLS_OFF");
    expect((await listCreators()).map((c) => c.id)).toEqual([DEFAULT_CREATOR_ID]);

    process.env.CC_TESTING_TOOLS = "on";
    try {
      expect((await post()).status).toBe(201);
    } finally {
      delete process.env.CC_TESTING_TOOLS;
    }
  });
});
