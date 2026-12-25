import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { cp, rm } from "node:fs/promises"; // their ...Sync twins trip over letters like ë in a Windows path
import path from "node:path";
import { Database } from "./database.ts";
import { Trouble } from "./files.ts";
import { freePort, pickPort } from "./ports.ts";
import { Program, type Said } from "./program.ts";
import { PORT, saveSettings, settings, type Settings } from "./settings.ts";

export interface State {
  is: "starting" | "running" | "stopping" | "trouble";
  /** What's going on, for the window. */
  text: string;
  /** Its address changed, because another program has the old one. */
  moved?: boolean;
}

const PROJECT = "https://github.com/Furqan-7/Miso";
const ALL = { recursive: true, force: true };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Looks whether something answers. Our own server also says that it's a Miso for one computer. */
async function answers(url: string): Promise<boolean> {
  return fetch(url, { signal: AbortSignal.timeout(3000), redirect: "manual" }).then(
    async (r) => (url.endsWith("/api/health") ? r.ok && ((await r.json()) as { edition?: string }).edition === "local" : r.status < 500),
    () => false,
  );
}

/** Miso on one computer: the database, the server and its website, started and stopped together. */
export class Miso {
  state: State = { is: "starting", text: "Starting" };
  private keys!: Settings;
  private database!: Database;
  private server!: Program;
  private site!: Program;
  private sitePort = 0;
  private watch: NodeJS.Timeout | null = null;
  private asked: ((m: Said) => void)[] = [];
  private under: Promise<void> | null = null;
  /** The database is ours to stop, and not another Miso's that runs in the same folder. */
  private ours = false;

  constructor(
    private readonly o: {
      /** The user's own folder. */
      home: string;
      /** What build.mjs made: server, website, PostgreSQL and the extension. */
      parts: string;
      version: string;
      onChange: (s: State) => void;
    },
  ) {}

  get url() {
    return `http://localhost:${this.keys.port}`;
  }
  private in = (...names: string[]) => path.join(this.o.home, ...names);
  private part = (...names: string[]) => path.join(this.o.parts, ...names);
  private set(is: State["is"], text: string, moved = this.state.moved) {
    this.state = { is, text, moved };
    this.o.onChange(this.state);
  }

  start(): Promise<void> {
    return (this.under ??= this.begin().finally(() => (this.under = null)));
  }

  private async begin(): Promise<void> {
    try {
      mkdirSync(this.in("logs"), { recursive: true, mode: 0o700 });
      if (process.platform !== "win32") chmodSync(this.o.home, 0o700);
      if (process.getuid?.() === 0) throw new Trouble("Miso doesn't run as the computer's administrator (root). Start it as yourself.");
      const folder = this.in("database");
      const first = !Database.exists(folder);
      this.set("starting", first ? "Setting things up. The first start takes a minute." : "Starting");
      this.keys = settings(this.o.home, !first);
      this.database = new Database(await this.postgres(), folder, this.in("logs", "database.log"), this.keys.databasePassword);

      if (await this.database.running()) {
        // Another Miso, which may still be starting. If nobody answers, one was cut off and left its database behind
        for (let i = 0; i < 10; i++, await sleep(500)) if (await answers(`${this.url}/api/health`)) throw new Trouble("Miso is already running on this computer. Look for its icon next to the clock.");
        await this.database.stop();
      }
      this.ours = true;
      if (!first && this.keys.version && this.keys.version !== this.o.version) await this.backUp(folder);

      const port = await pickPort(this.keys.port, PORT);
      const moved = !first && port !== this.keys.port;
      if (port !== this.keys.port) saveSettings(this.o.home, (this.keys = { ...this.keys, port }));
      await this.database.start();
      await this.startPrograms();
      if (this.keys.version !== this.o.version) saveSettings(this.o.home, (this.keys = { ...this.keys, version: this.o.version }));
      await this.putExtension();
      await this.tidy();
      this.watch = setInterval(() => void this.checkDatabase(), 60_000);
      this.set("running", "Miso is running", moved);
    } catch (e) {
      await this.end().catch(() => undefined);
      const why = e instanceof Error ? e.message : String(e);
      this.set("trouble", e instanceof Trouble ? why : `Miso couldn't start. ${why}`);
    }
  }

  /**
   * Where PostgreSQL runs from. Windows can't replace a program while it runs, and an AppImage is gone when
   * Miso is cut off, so there it gets a place of its own.
   */
  private async postgres(): Promise<string> {
    const from = this.part("postgres");
    if (process.platform !== "win32" && !process.env.APPIMAGE) return from;
    const name = `postgres-${readFileSync(path.join(from, "VERSION"), "utf8").trim()}`;
    const to = this.in("programs", name);
    if (!existsSync(to)) {
      const fresh = `${to}.new`;
      await rm(fresh, ALL);
      await cp(from, fresh, ALL);
      renameSync(fresh, to);
    }
    return to;
  }

  /** A new Miso may change the database. The one from before the change stays, until the next new Miso. */
  private async backUp(folder: string) {
    this.set("starting", "Keeping a copy of your data before the update");
    const fresh = this.in("backup.new");
    await rm(fresh, ALL);
    mkdirSync(fresh, { mode: 0o700 });
    await cp(folder, path.join(fresh, "database"), ALL);
    await cp(this.in("settings.json"), path.join(fresh, "settings.json"));
    writeFileSync(path.join(fresh, "VERSION"), `${this.keys.version}\n`);
    await rm(this.in("backup"), ALL);
    renameSync(fresh, this.in("backup"));
  }

  private async startPrograms() {
    this.sitePort = await freePort();
    const gaveUp = (why: string) => void this.end().then(() => this.set("trouble", `Miso stopped. ${why}`));
    this.site = new Program("The website", this.part("website", "start.mjs"), this.in("logs", "website.log"), () => ({ PORT: String(this.sitePort), HOSTNAME: "127.0.0.1" }), this.part("website"), { gaveUp });
    let ready!: () => void;
    let failed!: (e: Error) => void;
    const up = new Promise<void>((resolve, reject) => ((ready = resolve), (failed = reject)));
    this.server = new Program("The server", this.part("server", "index.js"), this.in("logs", "server.log"), () => this.serverEnv(), this.o.home, {
      said: (m) => (m.type === "ready" ? ready() : this.asked.shift()?.(m)),
      gaveUp: (why) => (failed(new Error(why)), gaveUp(why)),
    });
    this.site.start();
    this.server.start();
    const late = setTimeout(() => failed(new Error("The server didn't answer in time.")), 180_000);
    await up.finally(() => clearTimeout(late));
    for (let i = 0; !(await answers(`http://127.0.0.1:${this.sitePort}/open`)); i++) {
      if (i > 240) throw new Error("The pages didn't answer in time.");
      await sleep(250);
    }
  }

  private serverEnv = (): Record<string, string> => ({
    MISO_EDITION: "local",
    MISO_LAUNCHER: "1",
    PORT: String(this.keys.port),
    APP_URL: this.url,
    API_URL: this.url,
    WEB_URL: `http://127.0.0.1:${this.sitePort}`,
    DATABASE_URL: this.database.url,
    JWT_SECRET: this.keys.jwtSecret,
    ENCRYPTION_KEY: this.keys.encryptionKey,
    UPLOAD_DIR: this.in("files"),
    VAPID_PUBLIC_KEY: this.keys.pushPublic,
    VAPID_PRIVATE_KEY: this.keys.pushPrivate,
    VAPID_SUBJECT: PROJECT,
  });

  /** A database that was stopped from outside comes back by itself. */
  private async checkDatabase() {
    if (this.state.is !== "running" || (await this.database.running()) || this.state.is !== "running") return;
    await this.database.start().catch((e) => this.end().then(() => this.set("trouble", String(e.message ?? e))));
  }

  /** The Chrome extension that talks to this Miso, in a folder that Chrome can load. */
  get extensionFolder() {
    return this.in("Chrome extension");
  }
  private async putExtension() {
    await cp(this.part("extension"), this.extensionFolder, ALL);
    const config = path.join(this.extensionFolder, "config.js");
    writeFileSync(config, readFileSync(config, "utf8").replace(/DEFAULT_WEB_URL = "[^"]*"/, `DEFAULT_WEB_URL = "${this.url}"`));
  }

  /** PostgreSQL's folders from earlier versions. */
  private async tidy() {
    const programs = this.in("programs");
    const now = path.basename(await this.postgres());
    for (const old of existsSync(programs) ? readdirSync(programs) : []) if (old !== now) await rm(path.join(programs, old), ALL);
  }

  /** A link that opens Miso in the browser and signs in there, once and for two minutes. */
  async open(): Promise<string> {
    await this.under;
    if (this.state.is !== "running") throw new Trouble(this.state.text);
    return new Promise((resolve, reject) => {
      const late = setTimeout(() => (this.asked = this.asked.filter((a) => a !== answer), reject(new Trouble("Miso didn't answer. Try again in a moment."))), 10_000);
      const answer = (m: Said) => {
        clearTimeout(late);
        if (m.type === "open" && m.url) resolve(m.url);
        else reject(new Error(m.message ?? "Miso couldn't make a link"));
      };
      this.asked.push(answer);
      if (!this.server.say({ type: "open" })) {
        clearTimeout(late);
        this.asked = this.asked.filter((a) => a !== answer);
        reject(new Trouble("Miso is starting again. Try it in a few seconds."));
      }
    });
  }

  private async end() {
    if (this.watch) clearInterval(this.watch);
    this.watch = null;
    await Promise.all([this.server?.stop(), this.site?.stop(3)]);
    if (this.ours) await this.database.stop();
    this.ours = false;
  }

  async stop(): Promise<void> {
    await this.under;
    this.set("stopping", "Stopping");
    await this.end();
  }
}
