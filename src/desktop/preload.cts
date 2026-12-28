type Listener<T> = (value: T) => void;
interface DesktopIpc {
  contextBridge: { exposeInMainWorld(name: string, methods: object): void };
  ipcRenderer: {
    send(channel: string, data: unknown): void;
    invoke(channel: string): Promise<unknown>;
    on<T>(channel: string, fn: (event: unknown, value: T) => void): void;
  };
}
const { contextBridge, ipcRenderer } = require('electron') as DesktopIpc;
function subscribe<T>(channel: string, listener: Listener<T>) {
  ipcRenderer.on<T>(channel, (_event, value) => listener(value));
}
contextBridge.exposeInMainWorld('hagemiDesktop', {
  setInteractive: (value: boolean) => ipcRenderer.send('hagemi:interactive', !!value),
  setFocus: (value: boolean) => ipcRenderer.send('hagemi:focus', !!value),
  setHidden: (value: boolean) => ipcRenderer.send('hagemi:hidden', !!value),
  setLabels: (labels: unknown) =>
    ipcRenderer.send('hagemi:labels', labels && typeof labels === 'object' ? labels : {}),
  capture: () => ipcRenderer.invoke('hagemi:capture'),
  shortcut: () => ipcRenderer.invoke('hagemi:shortcut'),
  onCursor: (callback: Listener<{ x: number; y: number }>) => subscribe('hagemi:cursor', callback),
  onCommand: (callback: Listener<string>) => subscribe('hagemi:command', callback),
  onDisplay: (callback: Listener<string | number>) => subscribe('hagemi:display', callback),
});
