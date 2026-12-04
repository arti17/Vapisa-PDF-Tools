import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import vue from "@vitejs/plugin-vue";
import type { Plugin } from "vite";
// defineConfig from vitest/config is Vite's defineConfig plus the `test` section.
import { defineConfig } from "vitest/config";

const host = process.env.TAURI_DEV_HOST;

/**
 * pdf.js loads some data files at runtime: character maps and standard fonts
 * for PDFs that do not embed them, wasm decoders for JBIG2 / JPEG 2000 images
 * (common in scans) and ICC color profiles. The app is offline, so these files
 * are served from the app itself under /pdfjs/ instead of a CDN:
 * - dev: straight from node_modules/pdfjs-dist
 * - build: copied into dist/pdfjs
 */
function pdfjsAssets(): Plugin {
  const packageDir = fileURLToPath(new URL("./node_modules/pdfjs-dist/", import.meta.url));
  const folders = ["cmaps", "standard_fonts", "wasm", "iccs"];
  let isBuild = false;
  let outDir = "dist";

  return {
    name: "pdfjs-assets",
    configResolved(config) {
      isBuild = config.command === "build";
      outDir = path.resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use("/pdfjs", (req, res, next) => {
        const relative = decodeURIComponent((req.url ?? "").split("?")[0]).replace(/^\/+/, "");
        const file = path.join(packageDir, relative);
        const allowed =
          folders.some((folder) => relative.startsWith(`${folder}/`)) &&
          file.startsWith(packageDir) &&
          fs.existsSync(file) &&
          fs.statSync(file).isFile();
        if (!allowed) return next();
        if (file.endsWith(".wasm")) res.setHeader("Content-Type", "application/wasm");
        fs.createReadStream(file).pipe(res);
      });
    },
    closeBundle() {
      if (!isBuild) return;
      for (const folder of folders) {
        fs.cpSync(path.join(packageDir, folder), path.join(outDir, "pdfjs", folder), {
          recursive: true,
        });
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue(), pdfjsAssets()],

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },

  test: {
    environment: "jsdom",
    include: ["src/**/*.test.ts"],
  },
});
