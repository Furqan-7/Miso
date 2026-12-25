// Shared by the popup, the settings page and the sign-in worker.
// chrome.storage.local holds { webUrl, token, name }. The website passes /backend on to the API, so one
// address does for both, and the API answers this extension without any permission to read websites.
import { DEFAULT_WEB_URL } from "./config.js";

export class SignedOut extends Error {}

export async function getSettings() {
  const { webUrl = DEFAULT_WEB_URL, token = null, name = "" } = await chrome.storage.local.get(["webUrl", "token", "name"]);
  return { webUrl, token, name };
}

export const signOut = () => chrome.storage.local.remove(["token", "name"]);

/** Ask the API: with a body it's a POST. Answers with JSON, or with the bytes of a PDF. */
export async function call(path, body) {
  const { webUrl, token } = await getSettings();
  let res;
  try {
    res = await fetch(`${webUrl}/backend${path}`, {
      method: body ? "POST" : "GET",
      credentials: "omit",
      headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error(`We can't reach Miso at ${webUrl}. Check your connection, or the address in Settings.`);
  }
  const data = res.headers.get("content-type")?.includes("json") ? await res.json().catch(() => ({})) : await res.arrayBuffer();
  if (res.ok) {
    if (data instanceof ArrayBuffer && !res.headers.get("content-type")?.includes("pdf")) throw new Error(`${webUrl} doesn't answer like Miso. Check the address in Settings.`);
    return data;
  }
  if (res.status === 401 && token) {
    await signOut();
    throw new SignedOut("Your sign-in has ended. Sign in again.");
  }
  throw new Error(data.error || `Something went wrong (${res.status}). Try again.`);
}
