import { createHmac, randomBytes } from "node:crypto";
import { safeEqual } from "./crypto";

/** Codes from an authenticator app (RFC 6238: SHA-1, six digits, thirty seconds). */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32(bytes: Uint8Array): string {
  const bits = [...bytes].map((b) => b.toString(2).padStart(8, "0")).join("");
  return (bits.match(/.{1,5}/g) ?? []).map((b) => ALPHABET[parseInt(b.padEnd(5, "0"), 2)]).join("");
}
function unbase32(s: string): Buffer {
  const bits = [...s].map((c) => ALPHABET.indexOf(c).toString(2).padStart(5, "0")).join("");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}

export const newSecret = () => base32(randomBytes(20));
export const newBackupCodes = () => Array.from({ length: 10 }, () => base32(randomBytes(7)).slice(0, 10).toLowerCase().replace(/^(.{5})/, "$1-"));

export function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", unbase32(secret)).update(counter).digest();
  return String((h.readUInt32BE(h[h.length - 1] & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** Which half-minute this code belongs to, or null. Phones may be off by one. */
export function matchCode(secret: string, code: string, now = Date.now()): number | null {
  const step = Math.floor(now / 30_000);
  return [step, step - 1, step + 1].find((s) => safeEqual(codeAt(secret, s), code)) ?? null;
}

export const otpauthUrl = (email: string, secret: string) => `otpauth://totp/${encodeURIComponent(`Miso:${email}`)}?secret=${secret}&issuer=Miso`;
