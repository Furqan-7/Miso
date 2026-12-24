type Page = { status: number; body: string } | "down";

/**
 * A pretend internet for tests: the pages you put on it are there, everything else answers 404, and
 * nothing real is ever contacted. Use it with
 * `vi.mock("../src/lib/http", async (original) => (await import("./web")).pretend(await original()))`.
 */
export const web = {
  pages: new Map<string, Page>(),
  /** Every address somebody asked for. */
  asked: [] as string[],
  page(url: string, body: unknown, status = 200) {
    web.pages.set(url, { status, body: typeof body === "string" ? body : JSON.stringify(body) });
  },
  /** The server doesn't answer. */
  down(url: string) {
    web.pages.set(url, "down");
  },
  reset() {
    web.pages.clear();
    web.asked = [];
  },
};

async function fetchPage(url: string): Promise<Response> {
  web.asked.push(url);
  const page = web.pages.get(url);
  if (page === "down") throw new Error(`No answer from ${new URL(url).host}`);
  return page ? new Response(page.body, { status: page.status }) : new Response("Not found", { status: 404 });
}

/** The http library, reading from the pretend internet. */
export function pretend<T extends object>(real: T): T {
  const { HttpStatusError } = real as unknown as { HttpStatusError: new (url: string, status: number) => Error };
  const ok = async (url: string) => {
    const res = await fetchPage(url);
    if (!res.ok) throw new HttpStatusError(url, res.status);
    return res;
  };
  return { ...real, httpFetch: fetchPage, getJson: async (url: string) => (await ok(url)).json(), getText: async (url: string) => (await ok(url)).text() };
}
