import devServer from "@hono/vite-dev-server"
import fs from "fs"
import path from "path"
const __dirname = import.meta.dirname
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { inspectAttr } from 'kimi-plugin-inspect-react'

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  plugins: [
    devServer({ entry: "api/boot.ts", exclude: [/^\/(?!api\/|skill\.md$).*$/] }),
    ...(command === "serve" ? [inspectAttr()] : []),
    react(),
  ],
  server: {
    port: 3000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@contracts": path.resolve(__dirname, "./contracts"),
      "@db": path.resolve(__dirname, "./db"),
      "db": path.resolve(__dirname, "./db"),
    },
  },
  define: {
    // Whether scripts/motion/pack-motion.mjs put the motion composer's page in
    // public/motion/ for this build; src/lib/motion.ts turns it into the entry.
    __REED_MOTION__: JSON.stringify(fs.existsSync(path.resolve(__dirname, "public/motion/index.html"))),
  },
  envDir: path.resolve(__dirname),
  build: {
    outDir: path.resolve(__dirname, "dist/public"),
    emptyOutDir: true,
    // Font slices stay separate files: the browser fetches only the
    // unicode-range slices the text uses, while an inlined slice would be
    // downloaded with the entry stylesheet whether it is used or not.
    assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/i.test(file) ? false : undefined),
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, "/");
          if (normalized.endsWith("/src/lib/themes-imported/catalog.ts")) {
            return "themes-catalog";
          }
          const nmIdx = normalized.lastIndexOf("/node_modules/");
          if (nmIdx === -1) return undefined;
          const pkgPath = normalized.slice(nmIdx + "/node_modules/".length);
          const parts = pkgPath.split("/");
          const pkg = parts[0].startsWith("@") ? `${parts[0]}/${parts[1]}` : parts[0];
          if (
            pkg === "react" ||
            pkg === "react-dom" ||
            pkg === "scheduler" ||
            pkg === "react-router"
          ) {
            return "vendor-react";
          }
          if (
            pkg.startsWith("@codemirror/") ||
            pkg.startsWith("@lezer/") ||
            pkg === "style-mod" ||
            pkg === "w3c-keyname" ||
            pkg === "crelt"
          ) {
            return "vendor-codemirror";
          }
          if (pkg.startsWith("@radix-ui/")) {
            return "vendor-radix";
          }
          if (
            pkg.startsWith("@trpc/") ||
            pkg.startsWith("@tanstack/") ||
            pkg === "superjson"
          ) {
            return "vendor-trpc";
          }
          if (
            pkg === "markdown-it" ||
            pkg === "entities" ||
            pkg === "linkify-it" ||
            pkg === "mdurl" ||
            pkg === "uc.micro" ||
            pkg === "punycode"
          ) {
            return "vendor-markdown";
          }
          return undefined;
        },
      },
    },
  },
}));
