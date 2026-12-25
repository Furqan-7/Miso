import { GITHUB_API } from "../lib/project";

/**
 * The installers people can download, read from Miso's releases on GitHub. The page that shows them is made
 * again every ten minutes, so a new release appears by itself.
 */

export type System = "windows" | "mac" | "linux";
export interface Installer {
  system: System;
  /** Which computers it's for. */
  label: string;
  url: string;
  mb: number;
}
export interface Release {
  version: string;
  installers: Installer[];
}

/** By the file names that desktop/ gives them. */
const FILES: { system: System; label: string; name: RegExp }[] = [
  { system: "windows", label: "Installer (.exe)", name: /\.exe$/i },
  { system: "mac", label: "Apple silicon, M1 or later (.dmg)", name: /arm64\.dmg$/i },
  { system: "mac", label: "Intel (.dmg)", name: /x64\.dmg$/i },
  { system: "linux", label: "Any Linux (.AppImage)", name: /\.AppImage$/i },
  { system: "linux", label: "Debian and Ubuntu (.deb)", name: /\.deb$/i },
];

interface GithubRelease {
  tag_name: string;
  assets: { name: string; size: number; browser_download_url: string }[];
}

/** The newest release that has installers. Null means there's none yet, or that GitHub didn't say. */
export async function newestRelease(): Promise<Release | null> {
  const building = process.env.NEXT_PHASE === "phase-production-build";
  try {
    const res = await fetch(`${GITHUB_API}/releases/latest`, { headers: { accept: "application/vnd.github+json" }, next: { revalidate: 600 }, signal: AbortSignal.timeout(5000) });
    if (res.status === 404) return null; // nothing released yet
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const { tag_name, assets } = (await res.json()) as GithubRelease;
    const installers = FILES.flatMap(({ system, label, name }) =>
      assets.filter((a) => name.test(a.name)).slice(0, 1).map((a) => ({ system, label, url: a.browser_download_url, mb: Math.round(a.size / 1_000_000) })),
    );
    return installers.length ? { version: tag_name.replace(/^v/, ""), installers } : null;
  } catch (e) {
    // While the website runs, the page from ten minutes ago stays. There's no such page yet while it's being built.
    if (process.env.NODE_ENV === "production" && !building) throw e;
    return null;
  }
}
