import { getSettings, signOut } from "./api.js";

const input = document.getElementById("webUrl");
const saved = document.getElementById("saved");
input.value = (await getSettings()).webUrl;

document.getElementById("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const url = new URL(input.value); // type="url" lets nothing else through
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    saved.textContent = "Use an address that starts with https://";
    return;
  }
  input.value = url.origin;
  if (url.origin === (await getSettings()).webUrl) {
    saved.textContent = "Nothing changed.";
    return;
  }
  await signOut(); // the sign-in belongs to the old address
  await chrome.storage.local.set({ webUrl: url.origin });
  saved.textContent = "Saved. Click the Miso icon to sign in.";
});
