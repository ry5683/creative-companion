import { describe, expect, it } from "vitest";
import {
  MAX_PHOTOS,
  addPhoto,
  createProject,
  deleteProject,
  getProject,
  listProjects,
  readPhoto,
  removePhoto,
  updateProject,
} from "@/lib/store";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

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

  it("deletes a project and its photos", async () => {
    const project = await createProject("Test");
    await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" });
    await deleteProject(project.id);
    expect(await listProjects()).toEqual([]);
    await expect(getProject(project.id)).rejects.toMatchObject({ status: 404 });
  });
});
