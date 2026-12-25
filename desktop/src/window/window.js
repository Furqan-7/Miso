const $ = (id) => document.getElementById(id);
const TITLE = { starting: "Starting", running: "Miso is running", stopping: "Stopping", trouble: "Miso has a problem" };
const mac = navigator.userAgent.includes("Mac");

function show(s) {
  const running = s.is === "running";
  $("title").textContent = TITLE[s.is];
  $("text").textContent = running ? `${s.moved ? "Another program has Miso's old address, so sign the Chrome extension in again. " : ""}You can close this window. Miso stays ${mac ? "in the menu bar" : "next to the clock"} and works while your computer is on.` : s.is === "starting" ? (s.text === "Starting" ? "Miso opens in your browser in a moment." : s.text) : s.is === "stopping" ? "Finishing what's under way." : s.text;
  const main = $("main");
  main.textContent = s.is === "trouble" ? "Try again" : "Open Miso";
  main.dataset.do = s.is === "trouble" ? "again" : "open";
  main.disabled = !running && s.is !== "trouble";
  $("extension").disabled = !running;
  $("login").checked = s.login;
  $("update").hidden = !s.update;
  $("update").textContent = s.update ?? "";
  $("version").textContent = `Version ${s.version}`;
}

for (const el of document.querySelectorAll("[data-do]")) el.addEventListener("click", () => window.miso.do(el.dataset.do));
window.miso.onState(show);
window.miso.state().then(show);
