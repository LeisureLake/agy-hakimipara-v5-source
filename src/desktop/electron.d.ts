// Only the Electron APIs exposed to the floating desktop window.
// Electron is installed on demand in the desktop runtime, independently of the bridge.
declare module 'electron' {
  export type Bounds = { x: number; y: number; width: number; height: number };
  export type Display = {
    id: number;
    workArea: Bounds;
    size: { width: number; height: number };
    scaleFactor: number;
  };
  export type Item = {
    type?: 'radio' | 'separator';
    label?: string;
    accelerator?: string | undefined;
    checked?: boolean;
    click?: () => void;
    submenu?: Item[];
  };
  export type PageEvent = { sender: WebContents };
  interface WebContents {
    send(name: string, value: unknown): void;
    openDevTools(options: { mode: 'detach' }): void;
    setWindowOpenHandler(callback: (opts: { url: string }) => { action: 'deny' }): void;
    session: {
      setPermissionRequestHandler(
        fn: (contents: WebContents, permission: string, respond: (allow: boolean) => void) => void,
      ): void;
    };
    on(name: 'will-navigate', listener: (event: { preventDefault(): void }, url: string) => void): void;
    on(name: 'did-fail-load', listener: (event: unknown, code: number) => void): void;
    on(name: 'render-process-gone', listener: () => void): void;
    on(
      name: 'did-start-navigation',
      listener: (event: unknown, url: string, inPage: boolean, mainFrame: boolean) => void,
    ): void;
  }
  export class BrowserWindow {
    constructor(
      opts: Bounds & {
        title: string;
        backgroundColor: string;
        type?: string;
        webPreferences: {
          preload: string;
          contextIsolation: true;
          sandbox: true;
          nodeIntegration: false;
          spellcheck: boolean;
          devTools: boolean;
        };
      } & Record<
          | 'frame'
          | 'transparent'
          | 'hasShadow'
          | 'thickFrame'
          | 'resizable'
          | 'movable'
          | 'minimizable'
          | 'maximizable'
          | 'fullscreenable'
          | 'skipTaskbar'
          | 'focusable'
          | 'alwaysOnTop'
          | 'show',
          boolean
        >,
    );
    webContents: WebContents;
    setResizable(value: boolean): void;
    setBounds(bounds: Bounds): void;
    getBounds(): Bounds;
    isDestroyed(): boolean;
    showInactive(): void;
    hide(): void;
    setOpacity(value: number): void;
    setAlwaysOnTop(value: boolean, level: string): void;
    setVisibleOnAllWorkspaces(value: boolean, opts: { visibleOnFullScreen: boolean }): void;
    setIgnoreMouseEvents(value: boolean): void;
    once(name: 'ready-to-show', callback: () => void): void;
    loadURL(url: string): Promise<void>;
    setFocusable(value: boolean): void;
    focus(): void;
    blur(): void;
  }
  interface NativeImage {
    isEmpty(): boolean;
    resize(opts: { width: number; height: number; quality: string }): NativeImage;
    toJPEG(quality: number): Buffer;
  }
  export const nativeImage: { createFromPath(path: string): NativeImage; createEmpty(): NativeImage };
  export const desktopCapturer: {
    getSources(opts: {
      types: 'screen'[];
      thumbnailSize: { width: number; height: number };
      fetchWindowIcons: boolean;
    }): Promise<{ display_id: string; thumbnail: NativeImage }[]>;
  };
  export class Menu {
    static buildFromTemplate(items: Item[]): Menu;
  }
  export class Tray {
    constructor(icon: NativeImage);
    setContextMenu(menu: Menu): void;
    setToolTip(text: string): void;
    on(name: 'click', callback: () => void): void;
  }
  export const ipcMain: {
    on(name: 'hagemi:labels', handler: (event: PageEvent, value: Record<string, unknown>) => void): void;
    on(name: string, handler: (event: PageEvent, value: unknown) => void): void;
    handle(name: string, handler: (event: PageEvent) => unknown): void;
  };
  export const app: {
    exit(code: number): void;
    quit(): void;
    setName(v: string): void;
    setPath(name: string, v: string): void;
    setAppUserModelId(id: string): void;
    commandLine: { appendSwitch(name: string, value?: string): void };
    dock?: { hide(): void };
    whenReady(): Promise<void>;
    on(name: string, handler: () => void): void;
  };
  export const globalShortcut: { register(key: string, fn: () => void): boolean; unregisterAll(): void };
  export const shell: { openExternal(url: string): Promise<void> };
  export const powerMonitor: { getSystemIdleTime(): number };
  export const screen: {
    getCursorScreenPoint(): { x: number; y: number };
    getDisplayMatching(bounds: Bounds): Display;
    getAllDisplays(): Display[];
    getPrimaryDisplay(): Display;
    on(name: string, handler: () => void): void;
  };
}
