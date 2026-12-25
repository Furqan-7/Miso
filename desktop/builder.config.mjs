// How electron-builder makes the installers: pnpm pack (in desktop/). The file names are what the download page looks for.
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

/** With Apple's certificate in CSC_LINK, the Mac version is signed and can update itself. Without it, people have to allow it by hand. */
const signed = Boolean(process.env.CSC_LINK);
const notarize = Boolean(process.env.APPLE_API_KEY || process.env.APPLE_ID);

export default {
  appId: "io.github.furqan-7.miso",
  productName: "Miso",
  copyright: "Copyright © 2026 Furqan. Free software under the AGPL-3.0.",
  directories: { output: "installers", buildResources: "icons" },
  // Everything is packed already. No package folder comes along
  files: ["package.json", "app/*.cjs", "app/window/**", "!node_modules/**"],
  extraResources: [
    { from: "app/parts", to: "parts" },
    { from: "../LICENSE", to: "LICENSE.txt" },
    { from: "app/NOTICES.txt", to: "NOTICES.txt" },
  ],
  npmRebuild: false,
  electronLanguages: ["en-US"],
  // What a stranger with access to the computer could use to run their own code as Miso. It has to run as Node itself
  electronFuses: { runAsNode: true, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false, onlyLoadAppFromAsar: true, resetAdHocDarwinSignature: true },
  publish: { provider: "github", owner: "Furqan-7", repo: "Miso", releaseType: "draft" },

  win: { target: [{ target: "nsis", arch: "x64" }], icon: "icons/full.png", artifactName: "Miso-Windows.${ext}" },
  nsis: { oneClick: true, perMachine: false, deleteAppDataOnUninstall: false, createDesktopShortcut: true, runAfterFinish: true },

  mac: {
    target: ["dmg", "zip"],
    category: "public.app-category.productivity",
    minimumSystemVersion: "13.0",
    artifactName: "Miso-Mac-${arch}.${ext}",
    ...(signed ? { hardenedRuntime: true, notarize } : { identity: "-", hardenedRuntime: false, notarize: false }),
  },

  linux: { syncDesktopName: true, target: [{ target: "AppImage", arch: "x64" }, { target: "deb", arch: "x64" }], category: "Office", icon: "icons/full.png", artifactName: "Miso-Linux.${ext}", maintainer: "Furqan (https://github.com/Furqan-7/Miso)", synopsis: "Job search on your own computer" },

  /** PostgreSQL's files for a Mac work on both kinds of Mac. Each installer needs one of them. */
  async afterPack({ electronPlatformName, appOutDir, arch, packager }) {
    if (electronPlatformName !== "darwin") return;
    const kind = { 1: "x86_64", 3: "arm64" }[arch];
    const at = path.join(appOutDir, `${packager.appInfo.productFilename}.app`, "Contents", "Resources", "parts", "postgres");
    for (const f of readdirSync(at, { recursive: true, withFileTypes: true })) {
      const file = path.join(f.parentPath, f.name);
      if (f.isFile() && !file.includes(`${path.sep}share${path.sep}`) && (f.name.endsWith(".dylib") || f.parentPath.endsWith("bin"))) execFileSync("lipo", [file, "-thin", kind, "-output", file]);
    }
  },
};
