/**
 * Reads a PDF in a thread of its own, so nobody else has to wait meanwhile. A thread that takes too much
 * time or memory is stopped.
 */
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import type { PdfText } from "./pdfText";

const MAX_TIME = 20_000;
const MAX_MEMORY = 400e6;
const AT_ONCE = 3;

const fromSource = import.meta.url.endsWith(".ts"); // in development and in tests
const THREAD = new URL(fromSource ? "./pdfThread.ts" : "./pdfThread.js", import.meta.url);
const execArgv = fromSource ? ["--import", pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href] : [];

function inThread(file: Uint8Array, limits: { time: number; memory: number }): Promise<PdfText> {
  return new Promise((resolve, reject) => {
    const [started, before] = [Date.now(), process.memoryUsage.rss()];
    const thread = new Worker(THREAD, { workerData: file, execArgv, resourceLimits: { maxOldGenerationSizeMb: 512 } });
    const end = (result: PdfText | Error) => {
      clearInterval(watch);
      void thread.terminate();
      if (result instanceof Error) reject(result);
      else resolve(result);
    };
    const watch = setInterval(() => {
      if (Date.now() - started > limits.time) end(new Error("Reading the PDF took too long"));
      else if (process.memoryUsage.rss() - before > limits.memory) end(new Error("Reading the PDF took too much memory"));
    }, 50);
    thread.once("message", end);
    thread.once("error", (e) => end(e instanceof Error ? e : new Error(String(e))));
    thread.once("exit", () => end(new Error("Reading the PDF stopped early")));
  });
}

let running = 0;
const waiting: (() => void)[] = [];

export async function readPdf(file: Uint8Array, limits = { time: MAX_TIME, memory: MAX_MEMORY }): Promise<PdfText> {
  if (running < AT_ONCE) running++;
  else await new Promise<void>((go) => waiting.push(go)); // gets the place of the one that ends
  try {
    return await inThread(file, limits);
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}
