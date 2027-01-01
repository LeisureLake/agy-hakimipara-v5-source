interface Navigator {
  deviceMemory?: number;
}
interface HTMLElement {
  __lgLastLitO?: string;
  __lgLastLx?: string;
  __lgLastLy?: string;
  __ccSliderBound?: boolean;
  __lastOptTxt?: string;
}
type GlassLens = {
  lift?: number;
  active: boolean;
  items?: HTMLElement[] | null;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  filterW?: number;
  filterH?: number;
  sx?: number;
  sy?: number;
  skewDeg?: number;
  radiusPx?: number;
};
type GlassSave = Partial<{
  interactiveInput: boolean;
  skipInput: HTMLInputElement;
  debounceCurvMap: boolean;
  persistLocal: boolean;
  skipRemote: boolean;
  rebuildMaps: boolean;
  immediateRemote: boolean;
}>;
type GlassApi = {
  presets: Record<string, Record<string, number>>;
  get: () => Record<string, number>;
  getActivePreset: () => string;
  apply: (data: Record<string, unknown>, cfg?: GlassSave) => void;
  applyPreset: (key: string, cfg?: GlassSave) => boolean;
  applyFromRemote: (data: Record<string, unknown>) => void;
  reset: (cfg?: GlassSave) => void;
};
type GlassBox = {
  el: HTMLElement;
  x: number;
  y: number;
  w: number;
  h: number;
  cx: string;
  cy: string;
  cw: string;
  ch: string;
};
type GlassFilter = {
  id: string;
  filterEl: SVGElement;
  feImg: SVGElement;
  elR: SVGElement | null;
  elG: SVGElement;
  elB: SVGElement | null;
  pw: number;
  ph: number;
  mapKey: string;
};
type GlassTrack = {
  lens: HTMLElement;
  viewport: HTMLElement;
  scene: HTMLElement;
  filterId: string;
  cutoutVar: string;
  itemBoxes: GlassBox[];
  maskedItems: Set<HTMLElement>;
  trackFilter?: GlassFilter;
  wasActive?: boolean;
  isLiveClass?: boolean;
  itemCount: number;
  layoutSig?: string;
  trackW?: number;
  trackH?: number;
  lastW?: number;
  lastH?: number;
  lastR?: string;
  lastLensTf?: string;
  lastSceneTf?: string;
};
interface Window {
  HakimiLiquidGlass?: {
    getPowerProfile: () => {
      lowPower: boolean;
      hardwareConcurrency: number;
      deviceMemory: number;
      reducedMotion: boolean;
      powerMode: string;
    };
  };
  __lgSyncDropletLens?: (track: HTMLElement, cfg: GlassLens) => void;
  __lgDropletTextOptics?: {
    sync: (track: HTMLElement, cfg: GlassLens) => void;
    ensureFilter: (w: number, h: number, rPx: number, trackRec?: GlassTrack) => string;
    computeScales: () => Record<string, number>;
    generateRimMapUrl: Window['__lgOpticsMath']['generateDropletSquircleRimMapUrl'];
    getTrackRecord: (track: HTMLElement) => GlassTrack | null;
  };
  __lgIsControlDragging?: () => boolean;
  __lgWakeWebglOnce?: () => void;
  __lgRenderNow?: () => void;
}
