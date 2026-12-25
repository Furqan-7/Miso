import { app } from "electron";
import { autoUpdater } from "electron-updater";

/** Whether this build carries Apple's signature. Without one, a Mac doesn't let a program replace itself. */
declare const MISO_SIGNED: boolean;

const RELEASES = "https://github.com/Furqan-7/Miso/releases/latest";
const NEWEST = "https://api.github.com/repos/Furqan-7/Miso/releases/latest";
const HOURS = 60 * 60_000;

const newer = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.replace(/^v/, "").split(/[.-]/).map((n) => Number(n) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};

/** Looks for a new Miso on GitHub twice a day. Nothing about the user is sent, and nothing restarts by itself. */
export class Updates {
  /** What the menu says about it. Null = nothing new. */
  text: string | null = null;
  /** It's here already, and a restart puts it in place. */
  ready = false;
  /** Where to get it, when Miso can't do it alone. */
  page: string | null = null;

  constructor(private readonly o: { note: (what: string) => void; onChange: () => void }) {}

  private say(text: string | null) {
    this.text = text;
    this.o.onChange();
  }

  start() {
    if (!app.isPackaged) return;
    autoUpdater.logger = null;
    autoUpdater.on("error", (e) => this.o.note(`Update: ${e.message.split("\n")[0]}`));
    autoUpdater.on("update-available", ({ version }) => this.say(`Miso ${version} is being downloaded`));
    autoUpdater.on("update-downloaded", ({ version }) => {
      this.ready = true;
      this.say(`Restart to get Miso ${version}`);
    });
    void this.look();
    setInterval(() => void this.look(), 12 * HOURS);
  }

  async look(): Promise<void> {
    if (!app.isPackaged || this.ready) return;
    try {
      if (process.platform !== "darwin" || MISO_SIGNED) return void (await autoUpdater.checkForUpdates());
      const res = await fetch(NEWEST, { headers: { accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) return;
      const { tag_name: tag } = (await res.json()) as { tag_name: string };
      if (!newer(tag, app.getVersion())) return;
      this.page = RELEASES;
      this.say(`Get Miso ${tag.replace(/^v/, "")}`);
    } catch (e) {
      this.o.note(`Update: ${e instanceof Error ? e.message.split("\n")[0] : e}`); // offline, or nothing released yet
    }
  }

  install() {
    autoUpdater.quitAndInstall(true, true);
  }
}
