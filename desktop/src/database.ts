import { spawn } from "node:child_process";
import { existsSync, readFileSync, renameSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { Trouble, writePrivate } from "./files.ts";
import { freePort } from "./ports.ts";

const USER = "miso";
/** A database for one person on a laptop: little memory, one address, and no other way in than the password. */
const OPTIONS = { listen_addresses: "127.0.0.1", unix_socket_directories: "", max_connections: 20, shared_buffers: "64MB", jit: "off", timezone: "UTC", log_timezone: "UTC", log_min_messages: "warning", log_statement: "none" };

/** Runs one of PostgreSQL's own programs. `quiet` = it leaves another program running, which must not hold on to our output. */
function run(program: string, args: string[], o: { quiet?: boolean; seconds?: number } = {}): Promise<{ code: number; said: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(program, args, { windowsHide: true, stdio: o.quiet ? "ignore" : ["ignore", "pipe", "pipe"], env: { ...process.env, LC_ALL: "C", LANG: "C", PGDATA: undefined, PGPORT: undefined, PGOPTIONS: undefined } });
    let said = "";
    for (const s of [p.stdout, p.stderr]) s?.on("data", (d: Buffer) => (said = (said + d).slice(-4000)));
    const late = setTimeout(() => p.kill("SIGKILL"), (o.seconds ?? 60) * 1000);
    p.on("error", reject);
    p.on("close", (code) => {
      clearTimeout(late);
      resolve({ code: code ?? -1, said: said.trim() });
    });
  });
}

/** The real PostgreSQL, in the user's own folder. Nothing gets installed on the computer. */
export class Database {
  private port = 0;
  constructor(
    /** The folder with PostgreSQL's bin, lib and share. */
    private readonly programs: string,
    /** Where the data is. */
    readonly folder: string,
    private readonly log: string,
    private readonly password: string,
  ) {}

  private program(name: "initdb" | "pg_ctl") {
    return path.join(this.programs, "bin", process.platform === "win32" ? `${name}.exe` : name);
  }
  private version() {
    return readFileSync(path.join(this.folder, "PG_VERSION"), "utf8").trim();
  }

  static exists = (folder: string) => existsSync(path.join(folder, "PG_VERSION"));

  get url() {
    return `postgres://${USER}:${encodeURIComponent(this.password)}@127.0.0.1:${this.port}/postgres`;
  }

  async running(): Promise<boolean> {
    return Database.exists(this.folder) && (await run(this.program("pg_ctl"), ["status", "-D", this.folder])).code === 0;
  }

  /** First next to its place: a first start that breaks off leaves nothing that looks finished. */
  private async create() {
    const fresh = `${this.folder}.new`;
    await rm(fresh, { recursive: true, force: true });
    const words = `${this.folder}.password`;
    writePrivate(words, this.password);
    try {
      // Letters sort and compare the same on every system, whatever language the computer speaks
      const made = await run(this.program("initdb"), ["-D", fresh, "-U", USER, `--pwfile=${words}`, "--auth=scram-sha-256", "--encoding=UTF8", "--locale=C", "--locale-provider=builtin", "--builtin-locale=C.UTF-8"], { seconds: 300 });
      if (made.code !== 0) throw new Error(made.said.split("\n").filter((l) => /error|fatal|could not|cannot/i.test(l)).slice(-3).join(" ") || made.said.slice(-300) || `initdb ended with ${made.code}`);
    } finally {
      await rm(words, { force: true });
    }
    renameSync(fresh, this.folder);
  }

  async start(): Promise<void> {
    if (!Database.exists(this.folder)) await this.create();
    const ours = readFileSync(path.join(this.programs, "VERSION"), "utf8").trim().split(".")[0];
    if (this.version() !== ours) throw new Trouble(`Your data was made by a Miso with PostgreSQL ${this.version()}, and this one has ${ours}. Install the newest Miso.`);
    if (await this.running()) await this.stop(); // left behind by a Miso that was cut off
    this.port ||= await freePort();
    const options = Object.entries({ ...OPTIONS, port: this.port }).map(([k, v]) => `-c ${k}=${v}`).join(" ");
    const from = existsSync(this.log) ? statSync(this.log).size : 0;
    // pg_ctl also gives up a Windows administrator's rights, which PostgreSQL insists on
    const { code } = await run(this.program("pg_ctl"), ["start", "-D", this.folder, "-l", this.log, "-w", "-t", "120", "-s", "-o", options], { quiet: true, seconds: 150 });
    if (code !== 0) {
      const said = existsSync(this.log) ? readFileSync(this.log).subarray(from).toString("utf8").trim().split("\n").slice(-3).join(" ") : "";
      throw new Error(`The database didn't start. ${said}`.trim());
    }
  }

  async stop(): Promise<void> {
    if (!(await this.running())) return;
    for (const how of ["fast", "immediate"]) if ((await run(this.program("pg_ctl"), ["stop", "-D", this.folder, "-m", how, "-w", "-t", "30", "-s"], { seconds: 40 })).code === 0) return;
    throw new Error("The database didn't stop");
  }
}
