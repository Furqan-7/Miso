// Packages the extension: node extension/build.mjs  →  extension/dist/chromium/
// The source folder itself is the Chromium build, so "Load unpacked" on extension/ works too.
// APP_URL=https://miso.example makes the packaged one talk to that website.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const src = dirname(fileURLToPath(import.meta.url));
const out = join(src, "dist", "chromium");
const FILES = ["manifest.json", "api.js", "background.js", "config.js", "extract.js", "fill.js", "icon-16.png", "icon-32.png", "icon-48.png", "icon-128.png", "options.html", "options.js", "popup.css", "popup.html", "popup.js"];

rmSync(join(src, "dist"), { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of FILES) cpSync(join(src, f), join(out, f));

if (process.env.APP_URL) {
  const { origin } = new URL(process.env.APP_URL);
  const config = readFileSync(join(src, "config.js"), "utf8").replace(/DEFAULT_WEB_URL = "[^"]*"/, `DEFAULT_WEB_URL = "${origin}"`);
  writeFileSync(join(out, "config.js"), config);
}
console.log(`extension built → ${out} (Load unpacked in chrome://extensions)`);
