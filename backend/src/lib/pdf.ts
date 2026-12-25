/**
 * Reads a PDF in a process of its own, so nobody else has to wait meanwhile. One that takes too much time or
 * memory is stopped, and all it used is free again.
 */
import { fork } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { PdfText } from "./pdfText";

const MAX_TIME = 20_000;
const MAX_MEMORY = 400e6;
const AT_ONCE = 3;

const fromSource = import.meta.url.endsWith(".ts"); // in development and in tests
const READER = fileURLToPath(new URL(fromSource ? "./pdfReader.ts" : "./pdfReader.js", import.meta.url));
/** The desktop program is Electron, which has to be told to behave like Node. */
const env = process.versions.electron ? { ELECTRON_RUN_AS_NODE: "1" } : {};
const execArgv = ["--max-old-space-size=400", ...(fromSource ? ["--import", pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href] : [])];

/** The memory a process takes. Only Linux tells, which is where servers run. */
function memoryOf(pid?: number): number {
  try {
    return Number(/VmRSS:\s*(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))?.[1] ?? 0) * 1024;
  } catch {
    return 0;
  }
}

function inProcess(file: Uint8Array, limits: { time: number; memory: number }): Promise<PdfText> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    // It reads a file from a stranger, so it gets none of our keys
    const reader = fork(READER, { execArgv, env, serialization: "advanced", stdio: ["ignore", "ignore", "ignore", "ipc"] });
    const end = (result: PdfText | Error) => {
      clearInterval(watch);
      reader.kill("SIGKILL");
      if (result instanceof Error) reject(result);
      else resolve(result);
    };
    const watch = setInterval(() => {
      if (Date.now() - started > limits.time) end(new Error("Reading the PDF took too long"));
      else if (memoryOf(reader.pid) > limits.memory) end(new Error("Reading the PDF took too much memory"));
    }, 50);
    reader.on("message", (m: { read?: PdfText; error?: string }) => end(m.read ?? new Error(m.error)));
    reader.on("error", end);
    reader.on("exit", () => end(new Error("Reading the PDF stopped early")));
    reader.send(file, (e) => e && end(e));
  });
}

let running = 0;
const waiting: (() => void)[] = [];

export async function readPdf(file: Uint8Array, limits = { time: MAX_TIME, memory: MAX_MEMORY }): Promise<PdfText> {
  if (running < AT_ONCE) running++;
  else await new Promise<void>((go) => waiting.push(go)); // gets the place of the one that ends
  try {
    return await inProcess(file, limits);
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}
