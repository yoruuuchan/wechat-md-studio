import type { Hono } from "hono";
import type { HttpBindings } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import fs from "fs";
import path from "path";

type App = Hono<{ Bindings: HttpBindings }>;

/**
 * Whether an unmatched request should get the SPA shell instead of a 404.
 *
 * Every page and the editor are client routes, so their paths carry no file
 * extension. Deciding on the extension rather than on `Accept` is what makes
 * `/terms` reachable from a link checker, a preview crawler or plain curl: they
 * send a wildcard Accept, used to be answered 404, and so looked like broken
 * links even though a browser got the page. A path that names a file still
 * 404s — /missing.png and /wp-login.php ask for something that is not there —
 * and so does any write method, because a POST to an unknown path never reached
 * a route.
 */
/** Known client-side SPA routes served with HTTP 200; unknown extensionless paths render NotFound with HTTP 404. */
const KNOWN_SPA_ROUTES = new Set([
  "/",
  "/login",
  "/materials",
  "/drafts",
  "/themes",
  "/references",
  "/terms",
  "/feedback",
]);

export function isKnownSpaRoute(pathname: string): boolean {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return KNOWN_SPA_ROUTES.has(normalized);
}

export function spaFallbackFor(method: string, pathname: string): boolean {
  if (method !== "GET" && method !== "HEAD") return false;
  const last = pathname.split("/").pop() ?? "";
  return last === "" || !last.includes(".");
}

export function staticCacheControl(pathname: string): string {
  if (pathname.startsWith("/assets/")) {
    return "public, max-age=31536000, immutable";
  }
  if (pathname.startsWith("/fonts/")) {
    if (/\.(woff2|woff|ttf|otf)$/i.test(pathname)) {
      return "public, max-age=31536000, immutable";
    }
    if (pathname.endsWith(".css")) {
      return "public, max-age=604800";
    }
  }
  if (pathname === "/motion" || pathname.startsWith("/motion/")) {
    if (pathname === "/motion" || pathname === "/motion/" || pathname.endsWith(".html")) {
      return "no-cache";
    }
    return "public, max-age=31536000, immutable";
  }
  if (
    pathname.startsWith("/card-templates/") ||
    pathname.startsWith("/diagram-examples/") ||
    pathname === "/favicon.svg" ||
    pathname === "/apple-touch-icon.png" ||
    pathname === "/og-image.png"
  ) {
    return "public, max-age=86400";
  }
  if (pathname === "/" || pathname.endsWith(".html")) {
    return "no-cache";
  }
  return "public, max-age=3600";
}

export function serveStaticFiles(app: App, options?: { root?: string }) {
  const distPath = options?.root
    ? path.resolve(options.root)
    : path.resolve(import.meta.dirname, "../dist/public");
  const staticRoot = options?.root ? distPath : "./dist/public";

  let cachedIndexHtml: string | null = null;
  const readIndexHtml = (): string | null => {
    if (cachedIndexHtml !== null) return cachedIndexHtml;
    try {
      cachedIndexHtml = fs.readFileSync(path.resolve(distPath, "index.html"), "utf-8");
      return cachedIndexHtml;
    } catch {
      return null;
    }
  };

  app.use("*", async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      return next();
    }
    const p = c.req.path;
    if (
      p.startsWith("/api/") ||
      p === "/api" ||
      p.startsWith("/mcp") ||
      p.startsWith("/skill") ||
      p === "/llms.txt"
    ) {
      return next();
    }
    await next();
    if (c.res.status === 200 && !c.res.headers.has("Cache-Control")) {
      c.header("Cache-Control", staticCacheControl(p));
    }
  });

  app.use("*", serveStatic({ root: staticRoot }));

  app.notFound((c) => {
    if (!spaFallbackFor(c.req.method, c.req.path)) {
      return c.json({ error: "Not Found" }, 404);
    }
    const content = readIndexHtml();
    if (content === null) {
      return c.json({ error: "Not Found" }, 404);
    }
    c.header("Cache-Control", "no-cache");
    return c.html(content, isKnownSpaRoute(c.req.path) ? 200 : 404);
  });
}
