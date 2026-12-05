import http from "node:http";
import type { AddressInfo, LookupFunction } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fetchSiteInfo, publicLookup } from "@/lib/site/fetchSite";

/** Sends every name to the local test server (the app's own lookup refuses that). */
const toLocal: LookupFunction = (_host, options, callback) => {
  if (options.all) (callback as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [{ address: "127.0.0.1", family: 4 }]);
  else callback(null, "127.0.0.1", 4);
};

let server: http.Server;
let port = 0;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === "/") {
      res.writeHead(301, { Location: "/home" });
      return res.end();
    }
    if (req.url === "/home") {
      res.writeHead(200, { "Content-Type": "text/html" });
      return res.end(`<html><head><title>Lake Light Photo</title><link rel="stylesheet" href="/theme.css"><link rel="stylesheet" href="https://elsewhere.example/x.css"></head>
        <body><nav><a href="/">Home</a><a href="/stories/">Stories</a></nav></body></html>`);
    }
    if (req.url === "/theme.css") {
      res.writeHead(200, { "Content-Type": "text/css" });
      return res.end("body{background:#101418;color:#e8e4dc;font-family:'Work Sans',sans-serif} h1{font-family:Fraunces,serif}");
    }
    if (req.url === "/sneaky") {
      res.writeHead(302, { Location: `http://127.0.0.1:${port}/home` });
      return res.end();
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("reading a connected website", () => {
  it("follows redirects and reads the site's own stylesheet", async () => {
    const site = await fetchSiteInfo("https://www.lakelight.photo/", { lookup: toLocal, port });
    expect(site.host).toBe("lakelight.photo");
    expect(site.name).toBe("Lake Light Photo");
    expect(site.nav).toEqual(["Home", "Stories"]);
    expect(site.section).toBe("Stories");
    expect(site.path).toBe("stories");
    expect(site.bg).toBe("#101418");
    expect(site.fg).toBe("#e8e4dc");
    expect(site.body).toBe("Work Sans");
    expect(site.head).toBe("Fraunces");
  });

  it("won't follow a redirect to a private address written as an IP", async () => {
    const sneaky: LookupFunction = toLocal;
    const original = server.listeners("request")[0] as http.RequestListener;
    server.removeAllListeners("request");
    server.on("request", (req, res) => {
      if (req.url === "/") req.url = "/sneaky";
      original(req, res);
    });
    try {
      await expect(fetchSiteInfo("sneaky.photo", { lookup: sneaky, port })).rejects.toMatchObject({ code: "SITE_UNREACHABLE" });
    } finally {
      server.removeAllListeners("request");
      server.on("request", original);
    }
  });

  it("refuses names that resolve to this computer", async () => {
    const err = await new Promise<NodeJS.ErrnoException | null>((resolve) => publicLookup("localhost", {}, (e) => resolve(e)));
    expect(err?.code).toBe("EPRIVATE");
  });

  it("refuses an address that isn't a website", async () => {
    await expect(fetchSiteInfo("not an address")).rejects.toMatchObject({ code: "BAD_ADDRESS" });
  });
});
