import { describe, expect, it, vi } from "vitest";

// The stop route hands the export to the companion once it has answered (after()); here, at once.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => unknown) => void Promise.resolve().then(task),
}));
import { POST as lightroomRoute } from "@/app/api/projects/[id]/lightroom/route";
import { bearerToken } from "@/lib/auth";
import { hasMaterial } from "@/lib/drafts";
import { activeSession, readLightroomPhoto, startSession, stopSession, updateSession } from "@/lib/lightroom";
import { buildContext, buildSessionContext } from "@/lib/prompts";
import { addPhoto, createProject, getProject } from "@/lib/store";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

const photo = (lrId: string, extra: Record<string, unknown> = {}) => ({ lrId, name: `${lrId}.CR3`, ...extra });

describe("Lightroom sessions", () => {
  useTempDataDir();

  it("keeps only what each photo says, within limits", () => {
    expect(readLightroomPhoto({ lrId: "../etc" })).toBeNull();
    expect(
      readLightroomPhoto({ lrId: "A1-b2", rating: 9, pick: "maybe", label: "Plaid", keywords: ["vows", 3, ""], seconds: -4, caption: " Vows " }),
    ).toEqual({
      lrId: "A1-b2",
      name: "",
      rating: 5,
      pick: null,
      label: "",
      keywords: ["vows"],
      caption: "Vows",
      title: "",
      edits: "",
      seconds: 0,
    });
  });

  it("starts, updates and stops, keeping only photos with something to say", async () => {
    const project = await createProject("Ana and Theo");
    const { session } = await startSession(project.id);
    expect(activeSession(await getProject(project.id))?.id).toBe(session.id);
    await updateSession(project.id, session.id, {
      seen: 40,
      photos: [photo("a", { rating: 5, pick: "pick" }), photo("b"), photo("c", { keywords: ["first look"] })],
    });
    // The latest update for a photo wins, even when it now says less.
    const updated = await updateSession(project.id, session.id, { seen: 12, photos: [photo("a", { rating: 3 })] });
    expect(updated.seen).toBe(40);
    expect(updated.photos.map((p) => [p.lrId, p.rating, p.pick])).toEqual([
      ["a", 3, null],
      ["c", 0, null],
    ]);
    await stopSession(project.id, session.id);
    expect(activeSession(await getProject(project.id))).toBeNull();
    await expect(updateSession(project.id, session.id, { photos: [] })).rejects.toMatchObject({ code: "SESSION_ENDED" });
  });

  it("a new session ends one left open, and a quiet one stops counting as active", async () => {
    const project = await createProject("Ana and Theo");
    const first = (await startSession(project.id)).session;
    await startSession(project.id);
    const sessions = (await getProject(project.id)).sessions!;
    expect(sessions.find((s) => s.id === first.id)?.endedAt).toBeTruthy();
    const later = Date.parse(sessions.at(-1)!.updatedAt) + 11 * 60 * 1000;
    expect(activeSession(await getProject(project.id), later)).toBeNull();
  });

  it("adds an uploaded photo once, however often the plugin sends it", async () => {
    const project = await createProject("Ana and Theo");
    const file = { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "IMG_1.jpg" };
    await addPhoto(project.id, file, undefined, "lr-1");
    const again = await addPhoto(project.id, file, undefined, "lr-1");
    expect(again.photos.map((p) => p.lrId)).toEqual(["lr-1"]);
    await expect(addPhoto(project.id, file, undefined, "bad id!")).rejects.toMatchObject({ status: 400 });
  });

  it("gives the AI ratings, picks and the photographer's own captions, never edits or time", async () => {
    const project = await createProject("Ana and Theo");
    await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" }, undefined, "a");
    const { session } = await startSession(project.id);
    await updateSession(project.id, session.id, {
      seen: 120,
      photos: [
        photo("a", { rating: 5, pick: "pick", caption: "Theo laughing at the altar", edits: "warmer", seconds: 300 }),
        photo("z", { rating: 4, keywords: ["first dance"] }),
        photo("r", { rating: 5, pick: "reject" }),
      ],
    });
    const current = await getProject(project.id);
    const text = buildSessionContext(current);
    expect(text).toContain("Looked at 120 photos; 1 flagged as picks.");
    expect(text).toContain("P1: rated 5 of 5; flagged as a pick; caption: Theo laughing at the altar");
    expect(text).toContain("- rated 4 of 5; keywords: first dance");
    expect(text).not.toContain("warmer");
    expect(text).not.toContain("300");
    expect(text).not.toContain("rejected");
    expect(buildContext(current)).toContain("LIGHTROOM SESSION");
    // The photographer's own words in Lightroom are enough to write from.
    expect(hasMaterial(current)).toBe(true);
  });

  it("a Resolve timeline gives the AI its clips in order with the marker notes, and marks which still came from which clip", async () => {
    const project = await createProject("Ana and Theo");
    await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "rv.jpg" }, undefined, "rv-m-2-86640");
    const { session } = await startSession(project.id, { source: "resolve", timeline: "Highlight" });
    expect(session.source).toBe("resolve");
    await updateSession(project.id, session.id, {
      seen: 2,
      photos: [
        photo("rv-m-1-86400", { pick: "pick", label: "orange", caption: "Theo laughs mid-vow", title: "Vows", seconds: 10 }),
        photo("rv-m-2-86640", { caption: "First dance", seconds: 20 }),
      ],
    });
    const text = buildSessionContext(await getProject(project.id));
    expect(text).toContain('DAVINCI RESOLVE TIMELINE (the video the photographer edited: "Highlight"');
    expect(text).toContain("1. 10 s; flagged; marker names: Vows; marker notes: Theo laughs mid-vow");
    expect(text).toContain("2. 20 s (still attached as P1); marker notes: First dance");
    expect(text).not.toContain("LIGHTROOM SESSION");
    expect(text).not.toContain("orange");
  });

  it("the route starts, updates and stops a session", async () => {
    const project = await createProject("Ana and Theo");
    const ctx = { params: Promise.resolve({ id: project.id }) };
    const call = (body: unknown) =>
      lightroomRoute(new Request(`http://localhost/api/projects/${project.id}/lightroom`, { method: "POST", body: JSON.stringify(body) }), ctx);
    const started = await call({ action: "start" });
    expect(started.status).toBe(201);
    const { session } = await started.json();
    const updated = await (await call({ action: "update", sessionId: session.id, seen: 3, photos: [photo("a", { rating: 2 })] })).json();
    expect(updated.session).toEqual({ id: session.id, seen: 3, photos: 1 });
    expect((await call({ action: "stop", sessionId: session.id })).status).toBe(200);
    expect((await call({ action: "dance" })).status).toBe(400);
  });

  it("reads the plugin's token only from a well-formed Authorization header", () => {
    const req = (value?: string) => new Request("http://localhost/", value ? { headers: { authorization: value } } : {});
    expect(bearerToken(req("Bearer abc.def-ghi_jkl.mnopqrstuv"))).toBe("abc.def-ghi_jkl.mnopqrstuv");
    expect(bearerToken(req("Bearer short"))).toBeNull();
    expect(bearerToken(req("Basic abc.def-ghi_jkl.mnopqrstuv"))).toBeNull();
    expect(bearerToken(req())).toBeNull();
  });
});
