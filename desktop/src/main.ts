import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { app, BrowserWindow, ipcMain, Menu, nativeImage, shell, Tray, type MenuItemConstructorOptions } from "electron";
import { dataFolder } from "./files.ts";
import { Miso } from "./miso.ts";
import { Updates } from "./updates.ts";

const home = dataFolder();
const mac = process.platform === "darwin";
const linux = process.platform === "linux";
const picture = (name: string) => path.join(__dirname, "window", name);

mkdirSync(path.join(home, "logs"), { recursive: true, mode: 0o700 });
app.setPath("userData", path.join(home, "window")); // everything of Miso in one folder
app.disableHardwareAcceleration(); // one small window needs none
const note = (what: string) => {
  try {
    appendFileSync(path.join(home, "logs", "window.log"), `${new Date().toISOString()} ${what}\n`, { mode: 0o600 });
  } catch {
    // A full disk is reported by whoever needs it
  }
};

let window: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let stopped = false;

const miso = new Miso({
  home,
  parts: app.isPackaged ? path.join(process.resourcesPath, "parts") : path.join(__dirname, "parts"),
  version: app.getVersion(),
  onChange: (s) => {
    note(s.text);
    draw();
    if (s.is === "trouble") showWindow();
  },
});
const updates = new Updates({ note, onChange: () => draw() });

// ---------------------------------------------------------------- what people can do
async function openMiso() {
  try {
    await shell.openExternal(await miso.open());
  } catch (e) {
    note(String(e));
    showWindow();
  }
}

const DO: Record<string, () => unknown> = {
  open: openMiso,
  extension: () => shell.openPath(miso.extensionFolder),
  folder: () => shell.openPath(home),
  login: () => startsAtLogin(!startsAtLogin()),
  again: () => miso.start(),
  update: () => (updates.ready ? quit(() => updates.install()) : updates.page ? shell.openExternal(updates.page) : updates.look()),
  quit: () => quit(),
};

/** Whether Miso starts with the computer. It can only send and read while it runs. */
function startsAtLogin(change?: boolean): boolean {
  if (linux) {
    const file = path.join(process.env.XDG_CONFIG_HOME || path.join(homedir(), ".config"), "autostart", "miso.desktop");
    if (change === true) {
      mkdirSync(path.dirname(file), { recursive: true });
      const program = (process.env.APPIMAGE ?? process.execPath).replace(/(["`$\\])/g, "\\$1");
      writeFileSync(file, `[Desktop Entry]\nType=Application\nName=Miso\nExec="${program}" --hidden\nX-GNOME-Autostart-enabled=true\n`);
    }
    if (change === false) rmSync(file, { force: true });
    return change ?? existsSync(file);
  }
  const how = { args: ["--hidden"] };
  if (change !== undefined) app.setLoginItemSettings({ openAtLogin: change, ...how });
  return app.getLoginItemSettings(how).openAtLogin;
}

/** Everything stops first: the emails that are leaving, then the database. */
function quit(then: () => void = () => app.quit()) {
  if (quitting) return;
  quitting = true;
  void miso
    .stop()
    .catch((e) => note(String(e)))
    .finally(() => {
      stopped = true;
      then();
    });
}

// ---------------------------------------------------------------- what people see
const now = () => ({ ...miso.state, version: app.getVersion(), login: startsAtLogin(), update: updates.text });

function draw() {
  window?.webContents.send("state", now());
  if (!tray) return;
  const running = miso.state.is === "running";
  const menu: MenuItemConstructorOptions[] = [
    { label: running ? "Open Miso" : miso.state.is === "trouble" ? "Miso has a problem" : miso.state.text, enabled: running || miso.state.is === "trouble", click: () => (running ? void openMiso() : showWindow()) },
    { type: "separator" },
    { label: "Chrome extension", enabled: running, click: DO.extension },
    { label: "Your data", click: DO.folder },
    { label: "Start Miso when I log in", type: "checkbox", checked: startsAtLogin(), click: () => (DO.login(), draw()) },
    { type: "separator" },
    { label: updates.text ?? `Look for updates (this is ${app.getVersion()})`, click: DO.update },
    { label: "Quit Miso", click: DO.quit },
  ];
  tray.setContextMenu(Menu.buildFromTemplate(menu));
  tray.setToolTip(running ? "Miso is running" : "Miso");
}

function showWindow() {
  if (window) return window.isMinimized() ? window.restore() : window.show();
  window = new BrowserWindow({
    width: 420,
    height: 440,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    title: "Miso",
    icon: linux ? picture("icon.png") : undefined,
    backgroundColor: "#0c0c0c",
    show: false,
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  window.once("ready-to-show", () => window?.show());
  window.on("closed", () => (window = null));
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (e) => e.preventDefault());
  void window.loadFile(picture("index.html"));
}

ipcMain.handle("state", () => now());
ipcMain.handle("do", async (e, what: unknown) => {
  if (e.sender !== window?.webContents || typeof what !== "string" || !Object.hasOwn(DO, what)) return;
  await DO[what]();
  draw();
});

// ---------------------------------------------------------------- start
if (!app.requestSingleInstanceLock() || process.argv.includes("--quit")) app.exit();
else {
  // Started once more: people want to see it. An installer may ask it to make room with --quit
  app.on("second-instance", (_e, args) => (args.includes("--quit") ? quit() : miso.state.is === "running" ? void openMiso() : showWindow()));
  app.on("activate", () => (miso.state.is === "running" ? void openMiso() : showWindow()));
  app.on("window-all-closed", () => undefined); // the window is only one way to see that it runs
  app.on("before-quit", (e) => {
    if (stopped) return;
    e.preventDefault();
    quit();
  });
  void app.whenReady().then(async () => {
    if (!mac) Menu.setApplicationMenu(null);
    const quiet = process.argv.includes("--hidden") || (mac && app.getLoginItemSettings().wasOpenedAtLogin);
    try {
      const icon = nativeImage.createFromPath(picture(mac ? "trayTemplate.png" : "tray.png"));
      tray = new Tray(icon);
      tray.on("click", () => !mac && void openMiso());
    } catch (e) {
      note(`No icon next to the clock: ${e}`); // some Linux desktops have no place for one
    }
    draw();
    if (!quiet) showWindow();
    await miso.start();
    if (miso.state.is === "running" && !quiet) await openMiso();
    updates.start();
  });
}
