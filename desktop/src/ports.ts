import { createServer } from "node:net";

/** Listens for a moment. "localhost" has two addresses, and Miso needs the port on both of them. */
const canListen = (port: number, host: string) =>
  new Promise<number | null>((resolve) => {
    const s = createServer();
    s.once("error", (e: NodeJS.ErrnoException) => resolve(e.code === "EADDRNOTAVAIL" || e.code === "EAFNOSUPPORT" ? port : null)); // no IPv6 here
    s.listen({ port, host, exclusive: true }, () => {
      const { port: got } = s.address() as { port: number };
      s.close(() => resolve(got));
    });
  });

/** Any port that nobody uses, for what only Miso itself talks to. */
export async function freePort(): Promise<number> {
  const port = await canListen(0, "127.0.0.1");
  if (!port) throw new Error("This computer has no free port");
  return port;
}

/** The one Miso had last time, or else the first free one from Miso's own upwards. */
export async function pickPort(wanted: number, first: number): Promise<number> {
  for (const port of new Set([wanted, ...Array.from({ length: 20 }, (_, i) => first + i)])) if ((await canListen(port, "127.0.0.1")) && (await canListen(port, "::1"))) return port;
  return freePort();
}
