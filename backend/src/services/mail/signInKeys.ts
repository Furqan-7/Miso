import { config, isLocal } from "../../config";
import { decrypt, encrypt } from "../../lib/crypto";
import { forgetSettings, merge, read } from "../platform";
import { ProviderError } from "./common";

/** Who a mailbox can be connected through without giving Miso a password. */
export const SIGN_INS = ["google", "microsoft"] as const;
export type SignIn = (typeof SIGN_INS)[number];
export const MAKER: Record<SignIn, string> = { google: "Google", microsoft: "Microsoft" };

/** What an app shows Google or Microsoft to say who it is. One without a secret proves itself anew each time (PKCE). */
export interface SignInKey {
  id: string;
  secret: string | null;
}

/** Where the browser comes back to. It has to be entered at Google or Microsoft letter for letter. */
export const returnAddress = (who: SignIn) => `${config.API_URL}/api/oauth/${who}/callback`;

function fromFile(who: SignIn): SignInKey | null {
  const [id, secret] = who === "google" ? [config.GOOGLE_CLIENT_ID, config.GOOGLE_CLIENT_SECRET] : [config.MICROSOFT_CLIENT_ID, config.MICROSOFT_CLIENT_SECRET];
  return id ? { id, secret: secret || null } : null;
}

const SETTING = "signIn";
type Saved = Record<SignIn, { id: string; secret: string | null } | null>;
const savedKeys = () => (isLocal() ? read<Saved>(SETTING) : Promise.resolve({} as Partial<Saved>));

/** Online it's always ours. On a laptop, one that the user made comes first. */
export async function signInKey(who: SignIn): Promise<SignInKey | null> {
  const own = (await savedKeys())[who];
  return own ? { id: own.id, secret: own.secret && decrypt(own.secret) } : fromFile(who);
}

export async function needSignInKey(who: SignIn): Promise<SignInKey> {
  const key = await signInKey(who);
  // Online it's our mistake, and nobody has to connect anything again
  if (!key) throw new ProviderError(`Miso has no sign-in key for ${MAKER[who]}, so this mailbox can't be reached.${isLocal() ? " Connect it again." : ""}`, isLocal() ? "auth" : "temporary");
  return key;
}

/** Which ones work here, and which of them the user brought. */
export async function signInOptions() {
  const own = await savedKeys();
  return Object.fromEntries(SIGN_INS.map((who) => [who, { works: Boolean(own[who] ?? fromFile(who)), own: own[who]?.id ?? null }])) as Record<SignIn, { works: boolean; own: string | null }>;
}

export const saveSignInKey = (who: SignIn, key: SignInKey) => merge(SETTING, { [who]: { id: key.id, secret: key.secret && encrypt(key.secret) } });
export const forgetSignInKey = (who: SignIn) => merge(SETTING, { [who]: null });
export const forgetSignInKeys = () => forgetSettings(SETTING);
