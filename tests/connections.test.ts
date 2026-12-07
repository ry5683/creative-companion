import { describe, expect, it } from "vitest";
import { connectionState, connectionSummary } from "@/lib/social/useConnections";
import type { AccountView } from "@/lib/social/accounts";

const account = (p: Partial<AccountView>): AccountView => ({
  platform: "instagram",
  available: true,
  connected: false,
  name: null,
  handle: null,
  status: null,
  connectedAt: null,
  ...p,
});

describe("the connection dot on your photo", () => {
  it("is hidden while loading", () => {
    expect(connectionState(null, true)).toBeNull();
  });
  it("is green when an account is connected and working", () => {
    const list = [account({ connected: true, status: "ok" }), account({ platform: "bluesky" })];
    expect(connectionState(list, true)).toBe("ok");
    expect(connectionSummary(list, "ok")).toBe("1 account connected");
  });
  it("is red when an account needs connecting again, even if another works", () => {
    const list = [account({ connected: true, status: "reconnect" }), account({ platform: "bluesky", connected: true, status: "ok" })];
    expect(connectionState(list, true)).toBe("attention");
    expect(connectionSummary(list, "attention")).toBe("Instagram needs connecting again");
  });
  it("is red when nothing is connected but you could connect", () => {
    expect(connectionState([account({})], true)).toBe("none");
  });
  it("is hidden when your plan can't connect accounts or no platform is set up", () => {
    expect(connectionState([account({})], false)).toBeNull();
    expect(connectionState([account({ available: false })], true)).toBeNull();
  });
});
