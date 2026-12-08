import { describe, expect, it } from "vitest";
import { changeShootGroups, forgetShootGroup, getShootGroups } from "@/lib/shootGroups";
import { getStorage } from "@/lib/storage";
import { useTempDataDir } from "./helpers";

describe("shoot groups", () => {
  useTempDataDir();

  it("starts with no groups", async () => {
    expect(await getShootGroups()).toEqual({ groups: [], of: {} });
  });

  it("makes a group, moves shoots in and out, renames and removes it", async () => {
    let g = await changeShootGroups({ action: "add", name: "  Weddings  ", shoots: ["shoot-a"] });
    expect(g.groups).toHaveLength(1);
    const id = g.groups[0].id;
    expect(g.groups[0].name).toBe("Weddings");
    expect(g.of).toEqual({ "shoot-a": id });

    g = await changeShootGroups({ action: "move", shoot: "shoot-b", to: id });
    expect(g.of["shoot-b"]).toBe(id);
    g = await changeShootGroups({ action: "move", shoot: "shoot-b", to: null });
    expect(g.of["shoot-b"]).toBeUndefined();

    g = await changeShootGroups({ action: "rename", id, name: "Weddings 2026" });
    expect(g.groups[0].name).toBe("Weddings 2026");

    // Removing a group keeps its shoots: they just leave the group.
    g = await changeShootGroups({ action: "remove", id });
    expect(g).toEqual({ groups: [], of: {} });
  });

  it("refuses an empty or duplicate name and a group that isn't there", async () => {
    await changeShootGroups({ action: "add", name: "Portraits" });
    await expect(changeShootGroups({ action: "add", name: "   " })).rejects.toThrow(/name/);
    await expect(changeShootGroups({ action: "add", name: "portraits" })).rejects.toThrow(/already/);
    await expect(changeShootGroups({ action: "move", shoot: "x", to: "nope" })).rejects.toThrow(/isn't there/);
    await expect(changeShootGroups({ action: "explode" })).rejects.toThrow(/Unknown/);
  });

  it("ignores malformed saved data instead of failing", async () => {
    await getStorage().writeJson("shoot-groups.json", {
      groups: [{ id: "ok", name: "Fine" }, { id: "../bad", name: "x" }, { id: "ok", name: "dupe" }, { name: "no id" }],
      of: { s1: "ok", s2: "missing", "../s3": "ok" },
    });
    expect(await getShootGroups()).toEqual({ groups: [{ id: "ok", name: "Fine" }], of: { s1: "ok" } });
  });

  it("a deleted shoot leaves its group", async () => {
    const g = await changeShootGroups({ action: "add", name: "Clients", shoots: ["gone", "kept"] });
    await forgetShootGroup("gone");
    expect((await getShootGroups()).of).toEqual({ kept: g.groups[0].id });
  });
});
