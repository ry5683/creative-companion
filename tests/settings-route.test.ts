import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors";
import { useTempDataDir } from "./helpers";

/**
 * The settings route still answers when the plan can't be checked (for
 * example before the plans migration is applied). Otherwise the post preview
 * can't read the saved platforms and only ever shows Instagram.
 */

const plan = vi.hoisted(() => ({ fail: false, id: "studio" as "free" | "creator" | "studio" }));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

vi.mock("@/lib/billing/plan", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/billing/plan")>()),
  currentPlanId: async () => {
    if (plan.fail) throw new AppError(503, "PLAN_UNAVAILABLE", "Your plan couldn't be checked right now.");
    return plan.id;
  },
}));

const { GET, PATCH } = await import("@/app/api/settings/route");

const patch = (body: unknown) =>
  PATCH(new Request("http://localhost/api/settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));

describe("/api/settings platforms", () => {
  useTempDataDir();
  beforeEach(() => {
    plan.fail = false;
    plan.id = "studio";
  });

  it("saves and returns every platform on a paid plan", async () => {
    const saved = await patch({ platforms: ["instagram", "facebook", "x", "threads", "linkedin", "bluesky"] });
    expect(saved.status).toBe(200);
    const body = await (await GET(new Request("http://localhost/api/settings"))).json();
    expect(body.settings.platforms).toHaveLength(6);
    expect(body.platformLimit).toBeNull();
  });

  it("still loads when the plan can't be checked, with Free's cap", async () => {
    await patch({ platforms: ["instagram", "facebook", "x"] });
    plan.fail = true;
    const response = await GET(new Request("http://localhost/api/settings"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.platformLimit).toBe(2);
    expect(body.settings.platforms).toEqual(["instagram", "facebook"]);
  });

  it("lets a second platform be added while the plan can't be checked, but not a third", async () => {
    plan.fail = true;
    expect((await patch({ platforms: ["instagram", "bluesky"] })).status).toBe(200);
    expect((await patch({ platforms: ["instagram", "x", "bluesky"] })).status).toBe(402);
  });
});
