import { randomBytes } from "node:crypto";
import { closeSync, fsyncSync, openSync, renameSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

/** Everything of one person's Miso is in one folder: the database, their files, the keys and the logs. */
export function dataFolder(env = process.env, system: NodeJS.Platform = process.platform): string {
  if (env.MISO_HOME?.trim()) return path.resolve(env.MISO_HOME.trim());
  if (system === "win32") return path.join(env.LOCALAPPDATA || path.join(homedir(), "AppData", "Local"), "Miso");
  if (system === "darwin") return path.join(homedir(), "Library", "Application Support", "Miso");
  return path.join(env.XDG_DATA_HOME || path.join(homedir(), ".local", "share"), "miso");
}

/** Only the user may read it, and a computer that switches off halfway keeps the old one. */
export function writePrivate(file: string, text: string) {
  const fresh = `${file}.${randomBytes(4).toString("hex")}.new`;
  const f = openSync(fresh, "wx", 0o600);
  try {
    writeSync(f, text);
    fsyncSync(f);
  } finally {
    closeSync(f);
  }
  renameSync(fresh, file);
}

/** Something the user should read, in their words, not in a program's. */
export class Trouble extends Error {}
