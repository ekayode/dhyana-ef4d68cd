#!/usr/bin/env node
// Copies the web app into www/, the folder Capacitor packages into the iPhone app. Run: npm run www
import { cpSync, rmSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = dirname(dirname(fileURLToPath(import.meta.url))), OUT = join(ROOT, "www");
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT);
for (const f of ["index.html", "styles.css", "brand.css", "lib", "app.js", "scenes.js", "music.js", "manifest.webmanifest", "content", "audio", "images", "icons"])
  cpSync(join(ROOT, f), join(OUT, f), { recursive: true, filter: s => !s.endsWith(".DS_Store") });
console.log("Copied the app into www/");
