import { readdir } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GET as getPhotoRoute } from "@/app/api/projects/[id]/photos/[photoId]/route";
import {
  MAX_PHOTOS,
  MAX_THUMB_BYTES,
  addPhoto,
  createProject,
  deleteProject,
  getProject,
  listProjects,
  readPhoto,
  removePhoto,
  updateProject,
} from "@/lib/store";
import { PHOTO_BYTES, PNG_BYTES, useTempDataDir } from "./helpers";

describe("store", () => {
  useTempDataDir();

  it("creates, lists and reloads a project", async () => {
    const created = await createProject("  Maya and Jordan  ");
    expect(created.name).toBe("Maya and Jordan");
    expect((await listProjects()).map((p) => p.id)).toEqual([created.id]);
    expect(await getProject(created.id)).toEqual(created);
  });

  it("rejects an empty name", async () => {
    await expect(createProject("   ")).rejects.toMatchObject({ status: 400 });
  });

  it("returns 404 for unknown and malformed ids", async () => {
    await expect(getProject("00000000-0000-0000-0000-000000000000")).rejects.toMatchObject({ status: 404 });
    await expect(getProject("../../etc/passwd")).rejects.toMatchObject({ status: 404 });
  });

  it("stores, serves and removes a photo", async () => {
    const project = await createProject("Test");
    const withPhoto = await addPhoto(project.id, {
      bytes: PHOTO_BYTES,
      mimeType: "image/jpeg",
      originalName: "../sneaky/first-look.jpg",
    });
    const photo = withPhoto.photos[0];
    expect(photo.originalName).toBe("first-look.jpg");
    expect(photo.source).toBe("manual");
    expect((await readPhoto(project.id, photo.id)).bytes.equals(PHOTO_BYTES)).toBe(true);

    const without = await removePhoto(project.id, photo.id);
    expect(without.photos).toHaveLength(0);
    await expect(readPhoto(project.id, photo.id)).rejects.toMatchObject({ status: 404 });
  });

  it("rejects unsupported files and enforces the photo limit", async () => {
    const project = await createProject("Test");
    await expect(
      addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "application/pdf", originalName: "a.pdf" }),
    ).rejects.toMatchObject({ status: 400 });
    for (let i = 0; i < MAX_PHOTOS; i += 1) {
      await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: `${i}.jpg` });
    }
    await expect(
      addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "extra.jpg" }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("refuses files whose bytes are not the image type they claim", async () => {
    const project = await createProject("Test");
    const page = Buffer.from("<html><script>alert(1)</script></html>");
    await expect(addPhoto(project.id, { bytes: page, mimeType: "image/jpeg", originalName: "a.jpg" })).rejects.toMatchObject({ status: 400 });
    await expect(addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/png", originalName: "a.png" })).rejects.toMatchObject({ status: 400 });
    await expect(
      addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" }, { bytes: page, mimeType: "image/jpeg" }),
    ).rejects.toMatchObject({ status: 400 });
    expect((await getProject(project.id)).photos).toHaveLength(0);
  });

  it("keeps every change when saves overlap", async () => {
    const project = await createProject("Test");
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        updateProject(project.id, (p) => {
          p.notes.push({ id: `n${i}`, text: `note ${i}`, source: "manual" });
        }),
      ),
    );
    expect((await getProject(project.id)).notes).toHaveLength(10);
  });

  it("stores a thumbnail with a photo, serves it on request and removes it with the photo", async () => {
    const project = await createProject("Test");
    const thumbBytes = Buffer.from([0xff, 0xd8, 0xff, 0x01, 0xff, 0xd9]);
    const photo = (
      await addPhoto(
        project.id,
        { bytes: PNG_BYTES, mimeType: "image/png", originalName: "a.png" },
        { bytes: thumbBytes, mimeType: "image/jpeg" },
      )
    ).photos[0];
    expect(photo.hasThumb).toBe(true);
    const thumb = await readPhoto(project.id, photo.id, "thumb");
    expect(thumb.bytes.equals(thumbBytes)).toBe(true);
    expect(thumb.mimeType).toBe("image/jpeg");
    const full = await readPhoto(project.id, photo.id);
    expect(full.bytes.equals(PNG_BYTES)).toBe(true);
    expect(full.mimeType).toBe("image/png");

    // Through the route: ?size=thumb gets the thumbnail, anything else the full photo.
    const url = `http://localhost/api/projects/${project.id}/photos/${photo.id}`;
    const ctx = { params: Promise.resolve({ id: project.id, photoId: photo.id }) };
    const viaThumb = await getPhotoRoute(new Request(`${url}?size=thumb`), ctx);
    expect(viaThumb.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await viaThumb.arrayBuffer()).equals(thumbBytes)).toBe(true);
    const viaOther = await getPhotoRoute(new Request(`${url}?size=../../x`), ctx);
    expect(Buffer.from(await viaOther.arrayBuffer()).equals(PNG_BYTES)).toBe(true);

    await removePhoto(project.id, photo.id);
    expect(await readdir(path.join(process.env.CC_DATA_DIR!, "uploads", project.id))).toEqual([]);
  });

  it("serves the full photo as the thumbnail for photos added without one", async () => {
    const project = await createProject("Test");
    const photo = (await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" }))
      .photos[0];
    expect(photo.hasThumb).toBeUndefined();
    expect((await readPhoto(project.id, photo.id, "thumb")).bytes.equals(PHOTO_BYTES)).toBe(true);
  });

  it("refuses thumbnails that are not JPEG, empty or too large, and stores nothing", async () => {
    const project = await createProject("Test");
    const file = { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" };
    for (const thumb of [
      { bytes: PHOTO_BYTES, mimeType: "image/png" },
      { bytes: Buffer.alloc(0), mimeType: "image/jpeg" },
      { bytes: Buffer.alloc(MAX_THUMB_BYTES + 1), mimeType: "image/jpeg" },
    ]) {
      await expect(addPhoto(project.id, file, thumb)).rejects.toMatchObject({ status: 400 });
    }
    expect((await getProject(project.id)).photos).toHaveLength(0);
  });

  it("summarises where each wedding stands for the list", async () => {
    const project = await createProject("Test");
    const summary = async () => (await listProjects()).find((p) => p.id === project.id)!;
    expect(await summary()).toMatchObject({ stage: "start", draftCount: 0 });
    expect((await summary()).coverPhotoId).toBeUndefined();
    const photo = (await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" })).photos[0];
    expect((await summary()).coverPhotoId).toBe(photo.id);

    const meta = { approved: false, generatedAt: "", provider: "mock" };
    await updateProject(project.id, (p) => {
      p.narrative = { ...meta, text: "Story", generated: { text: "Story", paragraphs: [] } };
    });
    // A story alone is not a post yet.
    expect((await summary()).stage).toBe("start");
    await updateProject(project.id, (p) => {
      p.blog = { ...meta, title: "T", body: "B", generated: { title: "T", body: "B" }, narrativeSnapshot: "Story" };
    });
    expect(await summary()).toMatchObject({ stage: "drafts", draftCount: 1 });
    await updateProject(project.id, (p) => {
      p.blog!.approved = true;
      p.carousel = {
        ...meta,
        approved: true,
        concept: "C",
        slides: [],
        postCaption: "P",
        generated: { concept: "C", slides: [], postCaption: "P" },
        narrativeSnapshot: "Story",
      };
    });
    // The post and blog post approved: done. The reel script is optional.
    expect(await summary()).toMatchObject({ stage: "done", draftCount: 2 });
    // Once a reel script is written, it needs approving too.
    const reel = { hook: "H", shots: [], caption: "C", music: "M" };
    await updateProject(project.id, (p) => {
      p.reel = { ...meta, ...reel, generated: reel, narrativeSnapshot: "Story" };
    });
    expect(await summary()).toMatchObject({ stage: "drafts", draftCount: 3 });
    await updateProject(project.id, (p) => {
      p.reel!.approved = true;
    });
    expect(await summary()).toMatchObject({ stage: "done", draftCount: 3 });
  });

  it("counts a shoot as waiting until every post it asked for is approved", async () => {
    const meta = { approved: false, generatedAt: "", provider: "mock" };
    const reel = { hook: "H", shots: [], caption: "C", music: "M" };
    const project = await createProject("TikTok only");
    const summary = async () => (await listProjects()).find((p) => p.id === project.id)!;
    await updateProject(project.id, (p) => {
      p.make = ["reel"];
      p.reel = { ...meta, ...reel, generated: reel, narrativeSnapshot: "Story" };
    });
    // A shoot that only asked for a TikTok is waiting once the script is written.
    expect(await summary()).toMatchObject({ stage: "drafts", waitingCount: 1 });
    await updateProject(project.id, (p) => {
      p.reel!.approved = true;
    });
    expect(await summary()).toMatchObject({ stage: "done", waitingCount: 0 });

    const post = await createProject("Post only");
    await updateProject(post.id, (p) => {
      p.make = ["carousel"];
      p.carousel = {
        ...meta,
        approved: true,
        concept: "C",
        slides: [],
        postCaption: "P",
        generated: { concept: "C", slides: [], postCaption: "P" },
        narrativeSnapshot: "Story",
      };
    });
    // It never asked for a blog post, so the approved social post finishes it.
    expect((await listProjects()).find((p) => p.id === post.id)).toMatchObject({ stage: "done", waitingCount: 0 });
  });

  it("deletes a project and its photos", async () => {
    const project = await createProject("Test");
    await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" });
    await deleteProject(project.id);
    expect(await listProjects()).toEqual([]);
    await expect(getProject(project.id)).rejects.toMatchObject({ status: 404 });
  });
});
