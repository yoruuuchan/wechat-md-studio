import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { HttpBindings } from "@hono/node-server";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { serveStaticFiles, spaFallbackFor, staticCacheControl } from "./vite";

describe("spaFallbackFor", () => {
  it("serves a client route however the caller phrased its Accept", () => {
    for (const pathname of ["/", "/themes", "/terms", "/feedback", "/references", "/editor/abc"]) {
      expect(spaFallbackFor("GET", pathname)).toBe(true);
    }
  });

  it("serves a route written with a trailing slash", () => {
    expect(spaFallbackFor("GET", "/themes/")).toBe(true);
  });

  it("treats HEAD like GET, because a preview crawler may only ask for headers", () => {
    expect(spaFallbackFor("HEAD", "/terms")).toBe(true);
  });

  it("leaves anything that names a file as a 404", () => {
    for (const pathname of ["/missing.png", "/app.js", "/wp-login.php", "/.env", "/sitemap.xml"]) {
      expect(spaFallbackFor("GET", pathname)).toBe(false);
    }
  });

  it("does not pretend a write reached a route", () => {
    expect(spaFallbackFor("POST", "/themes")).toBe(false);
    expect(spaFallbackFor("PUT", "/themes")).toBe(false);
    expect(spaFallbackFor("DELETE", "/themes")).toBe(false);
  });

  it("decides on the last segment only", () => {
    expect(spaFallbackFor("GET", "/v1.2/themes")).toBe(true);
    expect(spaFallbackFor("GET", "/themes/x.html")).toBe(false);
  });
});

describe("staticCacheControl", () => {
  it("marks hashed assets and font binaries as immutable for 1 year", () => {
    expect(staticCacheControl("/assets/index-abc123.js")).toBe("public, max-age=31536000, immutable");
    expect(staticCacheControl("/assets/vendor-react-xyz.css")).toBe("public, max-age=31536000, immutable");
    expect(staticCacheControl("/fonts/files/geist.woff2")).toBe("public, max-age=31536000, immutable");
    expect(staticCacheControl("/fonts/files/font.woff")).toBe("public, max-age=31536000, immutable");
    expect(staticCacheControl("/fonts/files/font.ttf")).toBe("public, max-age=31536000, immutable");
    expect(staticCacheControl("/fonts/files/font.otf")).toBe("public, max-age=31536000, immutable");
  });

  it("caches font stylesheets for 7 days", () => {
    expect(staticCacheControl("/fonts/fonts-local.css")).toBe("public, max-age=604800");
    expect(staticCacheControl("/fonts/fonts-templates.css")).toBe("public, max-age=604800");
  });

  it("uses no-cache for motion HTML entrypoints and immutable for motion assets", () => {
    expect(staticCacheControl("/motion")).toBe("no-cache");
    expect(staticCacheControl("/motion/")).toBe("no-cache");
    expect(staticCacheControl("/motion/index.html")).toBe("no-cache");
    expect(staticCacheControl("/motion/embed.html")).toBe("no-cache");
    expect(staticCacheControl("/motion/assets/app-123.js")).toBe("public, max-age=31536000, immutable");
    expect(staticCacheControl("/motion/assets/app-123.css")).toBe("public, max-age=31536000, immutable");
    expect(staticCacheControl("/motion/font.woff2")).toBe("public, max-age=31536000, immutable");
  });

  it("caches templates, diagram examples, and favicon for 1 day", () => {
    expect(staticCacheControl("/card-templates/reed.json")).toBe("public, max-age=86400");
    expect(staticCacheControl("/diagram-examples/flow.svg")).toBe("public, max-age=86400");
    expect(staticCacheControl("/favicon.svg")).toBe("public, max-age=86400");
  });

  it("uses no-cache for root and any HTML file, and 1 hour fallback otherwise", () => {
    expect(staticCacheControl("/")).toBe("no-cache");
    expect(staticCacheControl("/index.html")).toBe("no-cache");
    expect(staticCacheControl("/docs/guide.html")).toBe("no-cache");
    expect(staticCacheControl("/robots.txt")).toBe("public, max-age=3600");
    expect(staticCacheControl("/fonts/OFL.txt")).toBe("public, max-age=3600");
  });
});

describe("serveStaticFiles", () => {
  const tempDirs: string[] = [];

  function makeTempPublic(files: Record<string, string>): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reed-static-test-"));
    tempDirs.push(dir);
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(dir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, "utf-8");
    }
    return dir;
  }

  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("sets Cache-Control headers on served static files and HEAD requests", async () => {
    const root = makeTempPublic({
      "index.html": "<!doctype html><html><body>SPA</body></html>",
      "favicon.svg": "<svg/>",
      "assets/app-abc.js": "console.log(1);",
      "fonts/fonts-local.css": "@font-face {}",
      "fonts/files/geist.woff2": "woff2data",
      "motion/index.html": "<html>motion</html>",
      "motion/assets/main.js": "console.log(2);",
      "card-templates/sample.json": "{}",
      "diagram-examples/sample.svg": "<svg/>",
      "robots.txt": "User-agent: *",
    });

    const app = new Hono<{ Bindings: HttpBindings }>();
    serveStaticFiles(app, { root });

    const cases: Array<[string, string]> = [
      ["/", "no-cache"],
      ["/assets/app-abc.js", "public, max-age=31536000, immutable"],
      ["/fonts/files/geist.woff2", "public, max-age=31536000, immutable"],
      ["/fonts/fonts-local.css", "public, max-age=604800"],
      ["/motion/", "no-cache"],
      ["/motion/assets/main.js", "public, max-age=31536000, immutable"],
      ["/card-templates/sample.json", "public, max-age=86400"],
      ["/diagram-examples/sample.svg", "public, max-age=86400"],
      ["/favicon.svg", "public, max-age=86400"],
      ["/robots.txt", "public, max-age=3600"],
    ];

    for (const [reqPath, expectedCache] of cases) {
      const res = await app.request(reqPath);
      expect(res.status, reqPath).toBe(200);
      expect(res.headers.get("Cache-Control"), reqPath).toBe(expectedCache);
    }

    const headRes = await app.request("/assets/app-abc.js", { method: "HEAD" });
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
  });

  it("skips /api/*, /mcp*, /skill*, /llms.txt and preserves pre-existing Cache-Control", async () => {
    const root = makeTempPublic({
      "index.html": "<html>SPA</html>",
    });

    const app = new Hono<{ Bindings: HttpBindings }>();
    app.get("/api/ping", (c) => c.json({ ok: true }));
    app.get("/mcp", (c) => c.text("mcp"));
    app.get("/skill.md", (c) => {
      c.header("Cache-Control", "no-cache");
      return c.text("skill");
    });
    app.get("/llms.txt", (c) => c.text("llms"));
    app.get("/custom", (c) => {
      c.header("Cache-Control", "private, max-age=60");
      return c.text("custom");
    });
    serveStaticFiles(app, { root });

    const apiRes = await app.request("/api/ping");
    expect(apiRes.status).toBe(200);
    expect(apiRes.headers.get("Cache-Control")).toBeNull();

    const mcpRes = await app.request("/mcp");
    expect(mcpRes.status).toBe(200);
    expect(mcpRes.headers.get("Cache-Control")).toBeNull();

    const skillRes = await app.request("/skill.md");
    expect(skillRes.status).toBe(200);
    expect(skillRes.headers.get("Cache-Control")).toBe("no-cache");

    const llmsRes = await app.request("/llms.txt");
    expect(llmsRes.status).toBe(200);
    expect(llmsRes.headers.get("Cache-Control")).toBeNull();

    const customRes = await app.request("/custom");
    expect(customRes.status).toBe(200);
    expect(customRes.headers.get("Cache-Control")).toBe("private, max-age=60");
  });

  it("caches SPA index.html in memory and sends Cache-Control: no-cache", async () => {
    const root = makeTempPublic({
      "index.html": "<!doctype html><html><body>Cached SPA</body></html>",
    });

    const app = new Hono<{ Bindings: HttpBindings }>();
    serveStaticFiles(app, { root });

    const readSpy = vi.spyOn(fs, "readFileSync");

    const first = await app.request("/themes");
    expect(first.status).toBe(200);
    expect(first.headers.get("Cache-Control")).toBe("no-cache");
    expect(await first.text()).toContain("Cached SPA");

    const second = await app.request("/terms");
    expect(second.status).toBe(200);
    expect(second.headers.get("Cache-Control")).toBe("no-cache");
    expect(await second.text()).toContain("Cached SPA");

    const unknownRoute = await app.request("/does-not-exist");
    expect(unknownRoute.status).toBe(404);
    expect(unknownRoute.headers.get("Cache-Control")).toBe("no-cache");
    expect(await unknownRoute.text()).toContain("Cached SPA");

    expect(readSpy).toHaveBeenCalledTimes(1);

    const missingFile = await app.request("/missing.png");
    expect(missingFile.status).toBe(404);
    expect(missingFile.headers.get("Cache-Control")).toBeNull();
  });

  it("falls back cleanly to 404 when index.html is missing", async () => {
    const root = makeTempPublic({});
    const app = new Hono<{ Bindings: HttpBindings }>();
    serveStaticFiles(app, { root });

    const res = await app.request("/themes");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not Found" });
  });
});
