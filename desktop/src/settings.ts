import { createECDH, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Trouble, writePrivate } from "./files.ts";

/** "MISO" on a phone's keys. */
export const PORT = 6476;

/** Made once, on the first start. Without `encryptionKey` nobody can read the mailbox password and the resume again. */
export interface Settings {
  port: number;
  databasePassword: string;
  jwtSecret: string;
  encryptionKey: string;
  /** For notifications in the browser. */
  pushPublic: string;
  pushPrivate: string;
  /** The Miso that used the database last. */
  version: string | null;
}

const secret = () => randomBytes(36).toString("base64url");

function pushKeys() {
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  const key = pair.getPrivateKey();
  return { pushPublic: pair.getPublicKey("base64url"), pushPrivate: Buffer.concat([Buffer.alloc(32 - key.length), key]).toString("base64url") };
}

const fileIn = (home: string) => path.join(home, "settings.json");
export const saveSettings = (home: string, s: Settings) => writePrivate(fileIn(home), `${JSON.stringify(s, null, 2)}\n`);

/** `used` says that there's a database already. New keys would lock its owner out, so then there have to be old ones. */
export function settings(home: string, used: boolean): Settings {
  const file = fileIn(home);
  if (!existsSync(file)) {
    if (used) throw new Trouble(`The file with Miso's keys is gone (${file}). Your data can't be read without it. Put it back from a backup of your computer.`);
    const fresh: Settings = { port: PORT, databasePassword: secret(), jwtSecret: secret(), encryptionKey: secret(), ...pushKeys(), version: null };
    saveSettings(home, fresh);
    return fresh;
  }
  try {
    const s = JSON.parse(readFileSync(file, "utf8")) as Settings;
    for (const key of ["databasePassword", "jwtSecret", "encryptionKey", "pushPublic", "pushPrivate"] as const) if (typeof s[key] !== "string" || s[key].length < 32) throw new Error(`${key} is missing`);
    return { ...s, port: Number.isInteger(s.port) && s.port > 0 && s.port < 65_536 ? s.port : PORT };
  } catch (e) {
    throw new Trouble(`The file with Miso's keys is damaged (${file}): ${e instanceof Error ? e.message : e}. Put it back from a backup of your computer.`);
  }
}
