declare const HAGEMI: HagemiRuntime;
interface HagemiRuntime {
  MARGIN: number;
  util: {
    clamp(value: number, low: number, high: number): number;
    lerp(a: number, b: number, t: number): number;
    rand(low: number, high: number): number;
    smooth(a: number, b: number, value: number): number;
    gauss(x: number, y: number, cx: number, cy: number, rx: number, ry: number): number;
  };
}
HAGEMI.MARGIN = 220;
HAGEMI.util = {
  clamp: (value, low, high) => Math.min(high, Math.max(low, value)),
  lerp: (a, b, t) => a + (b - a) * t,
  rand: (low, high) => low + Math.random() * (high - low),
  smooth(a, b, value) {
    const t = Math.min(1, Math.max(0, (value - a) / (b - a)));
    return t * t * (3 - 2 * t);
  },
  gauss: (x, y, cx, cy, rx, ry) => Math.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2)),
};
