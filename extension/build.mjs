// Packages the extension:  node extension/build.mjs
//   dist/chromium/  and  dist/jobpilot-chromium-<version>.zip  (Chrome, Edge, Brave, Opera → Chrome Web Store / Edge Add-ons)
//   dist/firefox/   and  dist/jobpilot-firefox-<version>.zip   (Firefox → addons.mozilla.org)
// The source folder itself is the Chromium build, so "Load unpacked" on extension/ works too.
//
// Store builds: EXTENSION_WEB_URL=https://app.example.com node extension/build.mjs
//   makes that address the default and the only host the extension may call, instead of every https site
//   (stores review broad host permissions much more slowly).
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

const src = dirname(fileURLToPath(import.meta.url));
const dist = join(src, "dist");
const FILES = ["manifest.json", "api.js", "extract.js", "autofill.js", "icon.svg", "icons", "options.html", "options.js", "popup.css", "popup.html", "popup.js"];
const manifest = JSON.parse(readFileSync(join(src, "manifest.json"), "utf8"));

/** Lock the extension to one JobPilot address (its origin) instead of any https site. */
export function lockToWebUrl(m, webUrl) {
  if (!webUrl) return m;
  const origin = new URL(webUrl).origin;
  return { ...m, host_permissions: [`${origin}/*`] };
}

/** Firefox MV3 differences: an add-on id, a minimum version, and options_ui. */
export function firefoxManifest(m) {
  const { options_page, ...rest } = m;
  return {
    ...rest,
    ...(options_page ? { options_ui: { page: options_page, open_in_tab: true } } : {}),
    browser_specific_settings: { gecko: { id: process.env.FIREFOX_ADDON_ID ?? "extension@jobpilot.app", strict_min_version: "115.0", data_collection_permissions: { required: ["personallyIdentifyingInfo", "websiteContent"] } } },
  };
}

// ---- minimal ZIP writer (stored + deflate), so packaging needs no extra tools
const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const deflated = deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const crc = crc32(data);
    const header = (sig, central) => {
      const b = Buffer.alloc(central ? 46 : 30);
      b.writeUInt32LE(sig, 0);
      let o = 4;
      if (central) b.writeUInt16LE(20, o), (o += 2);
      b.writeUInt16LE(20, o); b.writeUInt16LE(0x0800, o + 2); b.writeUInt16LE(useDeflate ? 8 : 0, o + 4);
      b.writeUInt16LE(0, o + 6); b.writeUInt16LE(0x21, o + 8); // 1980-01-01 00:00, fixed so builds are reproducible
      b.writeUInt32LE(crc, o + 10); b.writeUInt32LE(body.length, o + 14); b.writeUInt32LE(data.length, o + 18);
      b.writeUInt16LE(nameBuf.length, o + 22); b.writeUInt16LE(0, o + 24);
      if (central) { b.writeUInt16LE(0, o + 26); b.writeUInt16LE(0, o + 28); b.writeUInt16LE(0, o + 30); b.writeUInt32LE(0, o + 32); b.writeUInt32LE(offset, o + 36); }
      return b;
    };
    const local = Buffer.concat([header(0x04034b50, false), nameBuf, body]);
    locals.push(local);
    centrals.push(Buffer.concat([header(0x02014b50, true), nameBuf]));
    offset += local.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

function filesUnder(dir) {
  const out = [];
  const walk = (p) => {
    if (statSync(p).isDirectory()) for (const f of readdirSync(p).sort()) walk(join(p, f));
    else out.push(p);
  };
  walk(dir);
  return out;
}
function build(target, m) {
  const out = join(dist, target);
  mkdirSync(out, { recursive: true });
  for (const f of FILES) cpSync(join(src, f), join(out, f), { recursive: true });
  if (WEB_URL) {
    const apiJs = join(out, "api.js");
    const code = readFileSync(apiJs, "utf8");
    const next = code.replace(/export const DEFAULT_WEB_URL = "[^"]*";/, `export const DEFAULT_WEB_URL = ${JSON.stringify(new URL(WEB_URL).origin)};`);
    if (next === code) throw new Error("DEFAULT_WEB_URL not found in api.js");
    writeFileSync(apiJs, next);
  }
  writeFileSync(join(out, "manifest.json"), JSON.stringify(m, null, 2) + "\n");
  const entries = filesUnder(out).map((p) => ({ name: relative(out, p).split("\\").join("/"), data: readFileSync(p) }));
  const zipPath = join(dist, `jobpilot-${target}-${m.version}.zip`);
  writeFileSync(zipPath, zip(entries));
  return { out, zipPath, files: entries.length };
}

const WEB_URL = process.env.EXTENSION_WEB_URL;
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  rmSync(dist, { recursive: true, force: true });
  const base = lockToWebUrl(manifest, WEB_URL);
  if (WEB_URL) console.log(`locked to ${new URL(WEB_URL).origin}`);
  for (const [target, m] of [["chromium", base], ["firefox", firefoxManifest(base)]]) {
    const r = build(target, m);
    console.log(`${target}: ${r.files} files → ${relative(process.cwd(), r.out)}  (${relative(process.cwd(), r.zipPath)})`);
  }
  console.log("Chromium: chrome://extensions → Developer mode → Load unpacked → dist/chromium");
  console.log("Firefox:  about:debugging#/runtime/this-firefox → Load Temporary Add-on → dist/firefox/manifest.json");
}
