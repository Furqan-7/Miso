import tls from "node:tls";
import { config } from "../config";

/** Names that answer whenever the internet does. One of them is enough. */
const HOSTS = ["www.google.com", "github.com", "www.microsoft.com"];
const WAIT_MS = 5000;
const GOOD_FOR_MS = 5 * 60_000;

/** A handshake and nothing else. The certificate has to be right, so a hotel's login page doesn't pass for the internet. */
const reaches = (host: string) =>
  new Promise<void>((resolve, reject) => {
    const socket = tls.connect({ host, port: 443, servername: host, timeout: WAIT_MS }, () => {
      socket.destroy();
      resolve();
    });
    socket.on("timeout", () => socket.destroy(new Error("no answer")));
    socket.on("error", reject);
  });

let sure = 0;
let last: boolean | null = null;

/** Is this computer on the internet? A laptop is often not, and work that needs it has to wait instead of failing. */
export async function isOnline(now = Date.now()): Promise<boolean> {
  if (config.OFFLINE) return (last = false);
  if (last && now >= sure && now - sure < GOOD_FOR_MS) return true;
  last = await Promise.any(HOSTS.map(reaches)).then(
    () => true,
    () => false,
  );
  if (last) sure = now;
  return last;
}

/** What the last look found. Null = nobody has looked yet. */
export const wasOnline = () => last;
