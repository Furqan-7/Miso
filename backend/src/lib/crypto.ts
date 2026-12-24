import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "../config";

const key = createHash("sha256").update(config.ENCRYPTION_KEY).digest();

/** AES-256-GCM for OAuth tokens at rest. Format: base64(iv).base64(tag).base64(ciphertext) */
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv.toString("base64"), cipher.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}

/** The same, in letters that fit in a link. `decrypt` reads both. */
export const encryptForLink = (plain: string) => encrypt(plain).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");

export function decrypt(payload: string): string {
  const [iv, tag, data] = payload.split(".");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
}

export function randomToken(bytes = 16): string {
  return randomBytes(bytes).toString("base64url");
}

/** A secret only this server can work out again, so it doesn't have to be stored or configured. */
export const derive = (purpose: string, value: string) => createHmac("sha256", key).update(`${purpose}:${value}`).digest("base64url");

/** What we keep of a token we handed out: enough to recognise it, not enough to use it. */
export const fingerprint = (token: string) => createHash("sha256").update(token).digest("hex");

export const safeEqual = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
