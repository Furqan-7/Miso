// Runs the website's own server, and ends with the program that started it.
import path from "node:path";
import { pathToFileURL } from "node:url";

process.on("message", (m: { type?: string }) => m.type === "stop" && process.exit(0));
process.on("disconnect", () => process.exit(0));
await import(pathToFileURL(path.join(import.meta.dirname, "frontend", "server.js")).href);
process.send?.({ type: "ready" });
