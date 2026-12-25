import { call, getSettings } from "./api.js";

const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/**
 * Signing in happens on the website, in a window the browser opens, so the extension never sees a password.
 * It gets back a code that only it can use: the code belongs to a random text nobody else knows.
 * This lives here because the popup closes as soon as that window opens.
 */
async function signIn() {
  const { webUrl } = await getSettings();
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  let answer;
  try {
    answer = await chrome.identity.launchWebAuthFlow({ url: `${webUrl}/extension/connect?id=${chrome.runtime.id}&challenge=${challenge}`, interactive: true });
  } catch (e) {
    if (/not approve/i.test(e.message)) return; // they closed the window
    throw new Error(`We couldn't open Miso at ${webUrl}. Check the address in Settings.`);
  }
  const code = new URL(answer).searchParams.get("code");
  if (!code) return; // they chose "Not now"
  const { token, name } = await call("/auth/extension/token", { code, verifier });
  await chrome.storage.local.set({ token, name });
}

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message !== "signIn") return undefined;
  void signIn()
    .then(() => "", (e) => e.message)
    .then(async (error) => {
      await chrome.storage.session.set({ signInError: error });
      reply();
      await chrome.action.openPopup?.().catch(() => undefined); // back to where they were, where the browser allows it
    });
  return true;
});
