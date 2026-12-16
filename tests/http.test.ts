import { afterEach, describe, expect, it } from "vitest";
import { POST as createProjectRoute } from "@/app/api/projects/route";
import { checkRequestSource, handle } from "@/lib/http";
import { useTempDataDir } from "./helpers";

const ok = handle(async (request: Request) => Response.json({ ok: Boolean(request) }));

function request(url: string, headers: Record<string, string> = {}, method = "POST") {
  return new Request(url, { method, headers });
}

describe("checking where a request came from", () => {
  afterEach(() => {
    delete process.env.CC_ALLOWED_HOSTS;
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_URL;
    delete process.env.VERCEL_BRANCH_URL;
  });

  it("lets the testing site answer at its own Vercel addresses, and only a preview", () => {
    const branch = "cc-git-preview-testing-team.vercel.app";
    const build = "cc-abc123-team.vercel.app";
    process.env.VERCEL_BRANCH_URL = branch;
    process.env.VERCEL_URL = build;
    const at = (host: string) => request(`https://${host}/api/projects`, { host, origin: `https://${host}`, "sec-fetch-site": "same-origin" });
    // Production: only the names it lists.
    process.env.VERCEL_ENV = "production";
    expect(checkRequestSource(at(branch))?.status).toBe(403);
    process.env.VERCEL_ENV = "preview";
    expect(checkRequestSource(at(branch))).toBeNull();
    expect(checkRequestSource(at(build))).toBeNull();
    expect(checkRequestSource(at("someone-else.vercel.app"))?.status).toBe(403);
  });

  it("accepts the app's own pages on localhost", () => {
    for (const host of ["localhost:3000", "127.0.0.1:3000", "[::1]:3000"]) {
      const same = request(`http://${host}/api/projects`, {
        host,
        origin: `http://${host}`,
        "sec-fetch-site": "same-origin",
      });
      expect(checkRequestSource(same)).toBeNull();
    }
  });

  it("accepts requests with no browser headers, such as curl or a script on this computer", () => {
    expect(checkRequestSource(request("http://localhost:3000/api/projects", { host: "localhost:3000" }))).toBeNull();
  });

  it("refuses a page on another website", () => {
    const fromEvil = request("http://localhost:3000/api/projects", {
      host: "localhost:3000",
      origin: "https://evil.example",
      "sec-fetch-site": "cross-site",
    });
    expect(checkRequestSource(fromEvil)?.status).toBe(403);
    // Even if a browser left out Sec-Fetch-Site, the Origin gives it away.
    const originOnly = request("http://localhost:3000/api/projects", { host: "localhost:3000", origin: "https://evil.example" });
    expect(checkRequestSource(originOnly)?.status).toBe(403);
    const nullOrigin = request("http://localhost:3000/api/projects", { host: "localhost:3000", origin: "null" });
    expect(checkRequestSource(nullOrigin)?.status).toBe(403);
  });

  it("refuses another local port, which is a different site to the browser", () => {
    const otherPort = request("http://localhost:3000/api/projects", { host: "localhost:3000", origin: "http://localhost:5173" });
    expect(checkRequestSource(otherPort)?.status).toBe(403);
  });

  it("refuses DNS rebinding: a request addressed to another name, even from its own page", () => {
    const rebound = request("http://evil.example:3000/api/projects", {
      host: "evil.example:3000",
      origin: "http://evil.example:3000",
      "sec-fetch-site": "same-origin",
    });
    expect(checkRequestSource(rebound)?.status).toBe(403);
    // Reading data counts as much as changing it.
    expect(checkRequestSource(request("http://evil.example:3000/api/projects", { host: "evil.example:3000" }, "GET"))?.status).toBe(403);
  });

  it("accepts a host named in CC_ALLOWED_HOSTS, for a later hosted deployment", () => {
    process.env.CC_ALLOWED_HOSTS = "app.example.com, staging.example.com";
    const hosted = request("https://app.example.com/api/projects", { host: "app.example.com", origin: "https://app.example.com" });
    expect(checkRequestSource(hosted)).toBeNull();
  });

  it("handle() refuses before running the route, with a readable JSON error", async () => {
    const refused = await ok(request("http://localhost:3000/api", { host: "localhost:3000", "sec-fetch-site": "cross-site" }));
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({
      error: { code: "FORBIDDEN_SOURCE", message: "Requests from other websites are not accepted." },
    });
    const allowed = await ok(request("http://localhost:3000/api", { host: "localhost:3000" }));
    expect(allowed.status).toBe(200);
  });
});

describe("a real route", () => {
  useTempDataDir();

  it("will not create a project for another website (the case found in the audit)", async () => {
    const body = JSON.stringify({ name: "CSRF test" });
    const refused = await createProjectRoute(
      new Request("http://localhost:3000/api/projects", {
        method: "POST",
        headers: { host: "localhost:3000", "content-type": "text/plain", origin: "https://evil.example" },
        body,
      }),
    );
    expect(refused.status).toBe(403);
    const created = await createProjectRoute(
      new Request("http://localhost:3000/api/projects", {
        method: "POST",
        headers: { host: "localhost:3000", "content-type": "application/json", origin: "http://localhost:3000" },
        body,
      }),
    );
    expect(created.status).toBe(201);
  });
});

describe("routes a platform's sign-in page sends people back to", () => {
  const back = (method: string, host = "localhost:3000") =>
    request("http://localhost:3000/api/social/callback/x", { host, "sec-fetch-site": "cross-site", origin: "https://x.com" }, method);

  it("accept a visit from another site only as a GET, and only at the app's own address", () => {
    expect(checkRequestSource(back("GET"), { navigation: true })).toBeNull();
    expect(checkRequestSource(back("GET"))).not.toBeNull();
    expect(checkRequestSource(back("POST"), { navigation: true })).not.toBeNull();
    expect(checkRequestSource(back("GET", "evil.example"), { navigation: true })).not.toBeNull();
  });
});
