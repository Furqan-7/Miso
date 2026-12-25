// Miso without a window: node desktop/app/run.mjs. The desktop program does the same with an icon next to the clock.
import path from "node:path";
import { dataFolder } from "./files.ts";
import { Miso } from "./miso.ts";

declare const MISO_VERSION: string;

const home = dataFolder();
const miso = new Miso({ home, parts: process.env.MISO_PARTS ?? path.join(import.meta.dirname, "parts"), version: MISO_VERSION, onChange: (s) => console.log(s.text) });

let stopping = false;
const stop = async (code = 0) => {
  if (stopping) return;
  stopping = true;
  await miso.stop().catch((e) => console.error(String(e)));
  process.exit(code);
};
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => void stop());

await miso.start();
if (miso.state.is !== "running") process.exit(1);
if (miso.state.moved) console.log(`Another program has Miso's old address, so it's at ${miso.url} now.`);
const link = async () => console.log(`\nOpen this link in your browser. It works once, for two minutes:\n${await miso.open()}\n`);
await link();
console.log(`Your data: ${home}\nChrome extension: ${miso.extensionFolder}\n`);
if (process.stdin.isTTY) {
  console.log("Press Enter for a new link, Ctrl+C to stop Miso.");
  process.stdin.on("data", () => void link().catch((e) => console.error(e.message)));
}
process.on("message", (m: { type?: string }) => m.type === "stop" && void stop()); // Windows has no signal to ask with
