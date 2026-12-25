import { fork, type ChildProcess, type ForkOptions } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";

const MB = 1024 * 1024;
/** What a program needs to know about the computer. Everything else in our surroundings is none of its business. */
const PASS_ON = ["PATH", "HOME", "USER", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "SystemRoot", "SystemDrive", "windir", "TEMP", "TMP", "TMPDIR", "TZ", "LANG", "LC_ALL", "XDG_RUNTIME_DIR"];
const surroundings = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => PASS_ON.some((p) => p.toLowerCase() === k.toLowerCase())));
/** Virus scanners and offices often put a certificate of their own in between, which only the system knows. */
const TRUST = process.allowedNodeEnvironmentFlags.has("--use-system-ca") ? ["--use-system-ca"] : [];

export type Said = { type: string; url?: string; message?: string };

/** One of Miso's own programs. When it stops on its own it's started again, a little later each time. */
export class Program {
  private child: ChildProcess | null = null;
  private wanted = false;
  private stops: number[] = [];
  /** It worked once, so trying again makes sense. */
  private worked = false;
  constructor(
    private readonly name: string,
    private readonly file: string,
    private readonly log: string,
    private readonly env: () => Record<string, string>,
    private readonly cwd: string,
    private readonly on: { said?: (m: Said) => void; gaveUp: (why: string) => void },
  ) {}

  start(): void {
    this.wanted = true;
    if (existsSync(this.log) && statSync(this.log).size > 5 * MB) {
      rmSync(`${this.log}.old`, { force: true });
      renameSync(this.log, `${this.log}.old`);
    }
    const out = openSync(this.log, "a", 0o600);
    const how: ForkOptions & { windowsHide: boolean } = {
      execArgv: TRUST,
      cwd: this.cwd,
      stdio: ["ignore", out, out, "ipc"],
      windowsHide: true,
      env: { ...surroundings(), NODE_ENV: "production", ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: "1" } : {}), ...this.env() },
    };
    const child = fork(this.file, how);
    closeSync(out);
    this.child = child;
    child.on("message", (m) => {
      if ((m as Said).type === "ready") this.worked = true;
      this.on.said?.(m as Said);
    });
    child.on("error", () => undefined); // "exit" follows, or it never ran and nobody waits for it
    child.on("exit", (code, signal) => {
      if (this.child === child) this.child = null;
      if (this.wanted) this.again(`${this.name} stopped (${signal ?? code}). ${this.lastError()}`.trim());
    });
  }

  private again(why: string) {
    const now = Date.now();
    this.stops = [...this.stops.filter((t) => now - t < 10 * 60_000), now];
    if (this.stops.length > (this.worked ? 5 : 1)) {
      this.wanted = false;
      return this.on.gaveUp(why);
    }
    setTimeout(() => this.wanted && !this.child && this.start(), 1000 * 2 ** (this.stops.length - 1));
  }

  /** The server writes one line of JSON for everything it does. Node writes its own when a program breaks. */
  private lastError(): string {
    try {
      const lines = readFileSync(this.log, "utf8").trimEnd().split("\n").slice(-30).reverse();
      for (const l of lines) {
        if (/^(?:\w*Error|\[?\w+Error\b.*): /.test(l)) return l;
        if (!l.startsWith("{")) continue;
        const { level, error } = JSON.parse(l) as { level?: string; error?: string };
        if (level === "error" && error) return error.split("\n")[0];
      }
    } catch {
      // A log that can't be read is no reason to say less than we know
    }
    return "";
  }

  say(m: Said): boolean {
    return Boolean(this.child?.connected && this.child.send(m));
  }

  /** Asks first. One that doesn't listen, or doesn't come to an end, is stopped. */
  async stop(seconds = 12): Promise<void> {
    this.wanted = false;
    const { child } = this;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const gone = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    if (!this.say({ type: "stop" })) child.kill();
    const late = setTimeout(() => child.kill("SIGKILL"), seconds * 1000);
    await gone;
    clearTimeout(late);
  }
}
