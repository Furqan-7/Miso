// Puts together what runs on somebody's computer: node desktop/build.mjs  →  desktop/app/
// `node desktop/app/run.mjs` starts it without a window, and electron-builder makes installers of it.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { build } from "esbuild";
import { NtExecutable, NtExecutableResource } from "resedit";

const here = import.meta.dirname;
const root = path.join(here, "..");
const out = path.join(here, "app");
const parts = path.join(out, "parts");
const { version } = JSON.parse(readFileSync(path.join(here, "package.json"), "utf8"));
const windows = process.platform === "win32";
const say = (s) => console.log(`• ${s}`);

rmSync(out, { recursive: true, force: true });
mkdirSync(parts, { recursive: true });

// ---------------------------------------------------------------- the server
say("server");
// Some packages in it still expect what CommonJS gives them
const NODE = `import { createRequire as misoRequire } from "node:module"; const require = misoRequire(import.meta.url); const __filename = import.meta.filename; const __dirname = import.meta.dirname;`;
const server = path.join(parts, "server");
/** Small files that a package reads from its own folder go into the code, because it has no folder any more. */
const ownFiles = {
  name: "own-files",
  setup: (b) =>
    b.onLoad({ filter: /[\\/]node_modules[\\/].*\.m?js$/ }, (args) => {
      const code = readFileSync(args.path, "utf8");
      const packed = code.replace(/\breadFileSync\(new URL\((["'])(\.\/[\w./-]+)\1, import\.meta\.url\)\)/g, (_, _q, f) => `Buffer.from("${readFileSync(path.join(path.dirname(args.path), f)).toString("base64")}", "base64")`);
      return packed === code ? null : { contents: packed, loader: "js" };
    }),
};
await build({
  absWorkingDir: path.join(root, "backend"),
  entryPoints: { index: "src/index.ts", pdfReader: "src/lib/pdfReader.ts" },
  bundle: true,
  splitting: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outdir: server,
  chunkNames: "part-[hash]",
  external: ["stripe"], // nobody pays on a laptop
  banner: { js: NODE },
  plugins: [ownFiles],
  legalComments: "none",
  logLevel: "warning",
});
// A name that is there twice only shows when that part is needed, so look at all of them now
for (const f of readdirSync(server)) if (f.endsWith(".js")) execFileSync(process.execPath, ["--check", path.join(server, f)]);
cpSync(path.join(root, "db", "migrations"), path.join(server, "migrations"), { recursive: true });
writeFileSync(path.join(server, "package.json"), '{ "type": "module" }\n');
const ofBackend = createRequire(path.join(root, "backend", "package.json"));
// Fonts: the ones we print with, and what pdfkit wants to see when it starts
const fonts = path.dirname(ofBackend.resolve("dejavu-fonts-ttf/package.json"));
for (const f of ["package.json", "LICENSE", "ttf/DejaVuSans.ttf", "ttf/DejaVuSans-Bold.ttf"]) cpSync(path.join(fonts, f), path.join(server, "node_modules", "dejavu-fonts-ttf", f));
cpSync(path.join(path.dirname(ofBackend.resolve("pdfkit")), "data"), path.join(server, "data"), { recursive: true });

// ---------------------------------------------------------------- the website
say("website");
const frontend = path.join(root, "frontend");
execFileSync(process.execPath, [createRequire(path.join(frontend, "package.json")).resolve("next/dist/bin/next"), "build"], { cwd: frontend, stdio: process.env.CI ? "inherit" : ["ignore", "ignore", "inherit"], env: { ...process.env, MISO_EDITION: "local", NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" } });
const built = path.join(frontend, ".next-laptop");
const website = path.join(parts, "website");
const standalone = path.join(built, "standalone");
const real = (from) => path.basename(from) !== "node_modules"; // some of Next's own files start with that name
cpSync(path.join(standalone, "frontend"), path.join(website, "frontend"), { recursive: true, filter: real });
cpSync(path.join(built, "static"), path.join(website, "frontend", ".next-laptop", "static"), { recursive: true });
cpSync(path.join(frontend, "public"), path.join(website, "frontend", "public"), { recursive: true });
// pnpm's folders are full of links, which an installer for Windows can't make. Here every package has one place.
const placed = new Map();
const place = (from) => {
  const siblings = from.slice(0, from.lastIndexOf(`${path.sep}node_modules${path.sep}`) + "/node_modules".length);
  for (const name of readdirSync(siblings).flatMap((n) => (n.startsWith("@") ? readdirSync(path.join(siblings, n)).map((x) => `${n}/${x}`) : [n]))) {
    const it = realpathSync(path.join(siblings, name));
    // sharp makes pictures smaller, and Miso's pages have none that need it
    if (name === "sharp" || !existsSync(path.join(it, "package.json"))) continue;
    const { version: v } = JSON.parse(readFileSync(path.join(it, "package.json"), "utf8"));
    if (placed.has(name) && placed.get(name) !== v) throw new Error(`The website needs ${name} ${placed.get(name)} and ${v}. They can't both be in one place.`);
    if (placed.has(name)) continue;
    placed.set(name, v);
    cpSync(it, path.join(website, "node_modules", name), { recursive: true, dereference: true });
    place(it);
  }
};
place(realpathSync(path.join(standalone, "frontend", "node_modules", "next")));

// ---------------------------------------------------------------- PostgreSQL
/**
 * PostgreSQL's Windows programs read names in the computer's old character set, and stop at a folder like
 * C:\\Users\\Zoë, or can't even name it. A line in the program's manifest makes Windows give them UTF-8.
 */
function namesInUtf8(file) {
  const program = NtExecutable.from(readFileSync(file), { ignoreCert: true });
  const resources = NtExecutableResource.from(program);
  if (resources.entries.some((e) => e.type === 24)) throw new Error(`${file} has a manifest of its own now. Add the line to that one.`);
  const manifest = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo>
  <application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings><activeCodePage xmlns="http://schemas.microsoft.com/SMI/2019/WindowsSettings">UTF-8</activeCodePage></windowsSettings></application>
</assembly>
`;
  const bin = new TextEncoder().encode(manifest);
  resources.entries.push({ type: 24, id: 1, lang: 1033, codepage: 65001, bin: bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) });
  resources.outputResource(program);
  writeFileSync(file, Buffer.from(program.generate()));
}
say("PostgreSQL");
const pkg = `@embedded-postgres/${windows ? "windows" : process.platform}-${process.arch}`;
const postgres = path.join(path.dirname(createRequire(path.join(here, "package.json")).resolve(pkg)), "..");
const from = path.join(postgres, "native");
const to = path.join(parts, "postgres");
const library = windows ? /\.dll$/i : process.platform === "darwin" ? /\.dylib$/ : /\.so(?:\.[\d.]+)?$/;
const libFolder = windows ? "bin" : "lib";
const modules = windows ? "lib" : "lib/postgresql";
const share = windows ? "share" : "share/postgresql";
const ending = windows ? ".dll" : process.platform === "darwin" ? ".dylib" : ".so";
const keep = [];
const put = (file, source = path.join(from, file)) => {
  const target = path.join(to, file);
  mkdirSync(path.dirname(target), { recursive: true });
  cpSync(source, target, { dereference: true });
  keep.push(readFileSync(target));
};
for (const p of ["postgres", "initdb", "pg_ctl"]) put(`bin/${p}${windows ? ".exe" : ""}`);
// Without contrib: what a new database needs, and nothing that our migrations don't use
for (const m of ["plpgsql", "dict_snowball"]) put(`${modules}/${m}${ending}`);
cpSync(path.join(from, share), path.join(to, share), { recursive: true, filter: (f) => !/[\\/](?:locale|doc|man)(?:[\\/]|$)/.test(f) && (!/[\\/]extension[\\/]/.test(f) || /[\\/]plpgsql[^\\/]*$/.test(f)) });
// Its libraries: the ones that something we keep asks for by name. Several names can stand for one file.
const links = new Map(JSON.parse(readFileSync(path.join(from, "pg-symlinks.json"), "utf8")).map((l) => [path.posix.basename(l.target), path.join(postgres, l.source)]));
for (const f of readdirSync(path.join(from, libFolder))) if (library.test(f)) links.set(f, path.join(from, libFolder, f));
for (let i = 0; i < keep.length; i++) {
  const text = keep[i].toString("latin1").toLowerCase();
  for (const [name, source] of links) if (text.includes(`${name.toLowerCase()}\0`) && !existsSync(path.join(to, libFolder, name))) put(`${libFolder}/${name}`, source);
}
if (windows) {
  for (const p of ["postgres", "initdb", "pg_ctl"]) namesInUtf8(path.join(to, "bin", `${p}.exe`));
  // Microsoft's C++ runtime, which a new computer doesn't have. It may be passed on with a program.
  const studio = "C:\\Program Files\\Microsoft Visual Studio";
  const inside = (dir, name) => (existsSync(dir) ? readdirSync(dir).filter((n) => name.test(n)).map((n) => path.join(dir, n)) : []);
  const runtime = inside(studio, /^\d/).flatMap((y) => inside(y, /./)).flatMap((e) => inside(path.join(e, "VC", "Redist", "MSVC"), /^\d/)).flatMap((v) => inside(path.join(v, "x64"), /^Microsoft\.VC\d+\.CRT$/)).at(-1);
  if (!runtime) throw new Error("Microsoft's C++ runtime wasn't found. Install Visual Studio's build tools for C++.");
  for (const f of ["msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll"]) cpSync(path.join(runtime, f), path.join(to, "bin", f));
}
writeFileSync(path.join(to, "VERSION"), `${JSON.parse(readFileSync(path.join(postgres, "package.json"), "utf8")).version.replace(/(?:\.0)?-.*/, "")}\n`);
cpSync(path.join(postgres, "LICENSE.md"), path.join(to, "LICENSE-embedded-postgres.md"));

// ---------------------------------------------------------------- the extension
say("extension");
execFileSync(process.execPath, [path.join(root, "extension", "build.mjs")], { stdio: "ignore", env: { ...process.env, APP_URL: "http://localhost:6476" } });
cpSync(path.join(root, "extension", "dist", "chromium"), path.join(parts, "extension"), { recursive: true });

// ---------------------------------------------------------------- the launcher
say("launcher");
const common = { absWorkingDir: here, bundle: true, platform: "node", target: "node22", define: { MISO_VERSION: JSON.stringify(version), MISO_SIGNED: String(Boolean(process.env.CSC_LINK)) }, logLevel: "warning", legalComments: "none" };
await build({ ...common, entryPoints: ["src/run.ts"], format: "esm", outfile: path.join(out, "run.mjs") });
await build({ ...common, entryPoints: ["src/website.ts"], format: "esm", outfile: path.join(website, "start.mjs") });
await build({ ...common, entryPoints: { main: "src/main.ts", preload: "src/preload.ts" }, format: "cjs", outdir: out, outExtension: { ".js": ".cjs" }, external: ["electron"] });
cpSync(path.join(here, "src", "window"), path.join(out, "window"), { recursive: true });

// ---------------------------------------------------------------- whose work it is
say("notices");
const POSTGRES = `PostgreSQL ${readFileSync(path.join(to, "VERSION"), "utf8").trim()} (PostgreSQL Licence, https://www.postgresql.org/about/licence/), packed by https://github.com/leinelissen/embedded-postgres (MIT).
It comes with ICU (Unicode licence, https://icu.unicode.org), OpenSSL (https://www.openssl.org/source/license.html), libxml2 (MIT, https://gitlab.gnome.org/GNOME/libxml2), zlib (https://zlib.net),
and depending on the system liblzma (public domain, https://tukaani.org/xz/), lz4 and Zstandard (BSD, https://github.com/lz4/lz4, https://github.com/facebook/zstd), MIT Kerberos (https://web.mit.edu/kerberos/),
libintl and libiconv (LGPL 2.1 or later, separate files that can be replaced, source: https://www.gnu.org/software/gettext/ and https://www.gnu.org/software/libiconv/).

Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
Portions Copyright (c) 1994, The Regents of the University of California

Permission to use, copy, modify, and distribute this software and its documentation for any purpose, without fee, and without a written agreement is hereby granted, provided that the above copyright notice and this paragraph and the following two paragraphs appear in all copies.

IN NO EVENT SHALL THE UNIVERSITY OF CALIFORNIA BE LIABLE TO ANY PARTY FOR DIRECT, INDIRECT, SPECIAL, INCIDENTAL, OR CONSEQUENTIAL DAMAGES, INCLUDING LOST PROFITS, ARISING OUT OF THE USE OF THIS SOFTWARE AND ITS DOCUMENTATION, EVEN IF THE UNIVERSITY OF CALIFORNIA HAS BEEN ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

THE UNIVERSITY OF CALIFORNIA SPECIFICALLY DISCLAIMS ANY WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE. THE SOFTWARE PROVIDED HEREUNDER IS ON AN "AS IS" BASIS, AND THE UNIVERSITY OF CALIFORNIA HAS NO OBLIGATIONS TO PROVIDE MAINTENANCE, SUPPORT, UPDATES, ENHANCEMENTS, OR MODIFICATIONS.`;
const listed = (cwd) => {
  const all = JSON.parse(execFileSync("pnpm", ["licenses", "list", "--prod", "--json"], { cwd, shell: windows, maxBuffer: 1e8 }).toString());
  return Object.values(all).flat();
};
/** Only used while building, or left out above. */
const NOT_INSIDE = /^(?:sharp|@img\/.*|caniuse-lite|@playwright\/test|esbuild|@esbuild\/.*|@embedded-postgres\/.*)$/;
const texts = new Map();
for (const p of [...listed(root), ...listed(here)]) {
  if (NOT_INSIDE.test(p.name)) continue;
  const dir = p.paths.find((d) => existsSync(d));
  const file = dir && readdirSync(dir).find((f) => /^(?:licen[cs]e|copying)/i.test(f) && statSync(path.join(dir, f)).isFile());
  const text = file ? readFileSync(path.join(dir, file), "utf8").trim() : `Licence: ${p.license}. ${p.homepage ?? `https://www.npmjs.com/package/${p.name}`}`;
  const line = `${p.name} ${p.versions.join(", ")} (${p.license})${p.license === "MPL-2.0" ? `, source: https://www.npmjs.com/package/${p.name}` : ""}`;
  texts.set(text, [...(texts.get(text) ?? []), line]);
}
const RULE = `\n\n${"=".repeat(80)}\n\n`;
writeFileSync(path.join(out, "NOTICES.txt"), `Miso is free software under the GNU Affero General Public License, version 3: https://github.com/Furqan-7/Miso\nIt contains the work of many others, listed here with their licences.${RULE}${[POSTGRES, ...[...texts].map(([text, who]) => `${[...new Set(who)].sort().join("\n")}\n\n${text}`)].join(RULE)}\n`);

const size = (dir) => readdirSync(dir, { withFileTypes: true, recursive: true }).reduce((n, f) => n + (f.isFile() ? statSync(path.join(f.parentPath, f.name)).size : 0), 0);
for (const p of readdirSync(parts)) say(`${p}: ${Math.round(size(path.join(parts, p)) / 1e6)} MB`);
