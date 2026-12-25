import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("miso", {
  state: () => ipcRenderer.invoke("state"),
  do: (what: string) => ipcRenderer.invoke("do", what),
  onState: (seen: (s: unknown) => void) => ipcRenderer.on("state", (_e, s) => seen(s)),
});
