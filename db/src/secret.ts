import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { customType } from "drizzle-orm/pg-core";

/**
 * Columns for what only the person may read: their emails, the answers they got, their resume. The text is
 * encrypted on its way into the database, so a copy of the database (a backup, a stolen disk) doesn't show it.
 * The database can't look into it either: compare such a column in code, never in a query.
 */
export const SEALED = "enc1:";
let key: Buffer | null = null;

/** Once, before the first query. Every program gets it from its settings. */
export function setSecret(secret: string) {
  key = Buffer.from(hkdfSync("sha256", secret, "", "miso texts", 32));
}
function secretKey(): Buffer {
  if (!key) throw new Error("setSecret() has to run before anything is read or written");
  return key;
}

/** AES-256-GCM: the nonce, the tag, then the text. */
export function sealBytes(plain: Buffer): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(), nonce);
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]);
}
export function unsealBytes(sealed: Buffer): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", secretKey(), sealed.subarray(0, 12), { authTagLength: 16 });
  decipher.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
}

/** Nothing stays nothing, so a query can still tell whether there's a text. */
export const seal = (plain: string) => (plain ? SEALED + sealBytes(Buffer.from(plain, "utf8")).toString("base64") : plain);
/** Text from before it was encrypted comes back as it is. */
export const unseal = (stored: string) => (stored.startsWith(SEALED) ? unsealBytes(Buffer.from(stored.slice(SEALED.length), "base64")).toString("utf8") : stored);

export const secretText = customType<{ data: string; driverData: string }>({ dataType: () => "text", toDriver: seal, fromDriver: unseal });

/** The same for a list or an object: one encrypted text inside the JSON column. */
export const secretJson = customType<{ data: unknown; driverData: unknown }>({
  dataType: () => "jsonb",
  toDriver: (value) => JSON.stringify(seal(JSON.stringify(value))),
  fromDriver: (stored) => (typeof stored === "string" ? JSON.parse(unseal(stored)) : stored),
});
