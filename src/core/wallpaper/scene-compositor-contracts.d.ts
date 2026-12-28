export type Props = Record<string, unknown> | null;

export interface PkgEntry {
  path: string;
  slice(): Buffer;
}

interface Size {
  width: number;
  height: number;
  opaqueRatio: number;
}

export interface Bitmap extends Size {
  kind: 'rgba';
  rgba: Buffer;
}

interface Video extends Size {
  kind: 'video';
  buffer: Buffer;
  mime: string;
  ext: string;
}

export type CachedTexture = Bitmap | Video | (Size & { kind: 'unsupported_encoded' });

export type Texture =
  | (Bitmap & { mime: string; ext: string; materialize: () => Buffer })
  | Video
  | (Size & { kind: 'encoded'; mime: string; ext: string; buffer: Buffer });

export interface SceneOptions {
  decodeTexBuffer?: (data: Buffer) => Texture;
  encodeRgbaToPng?: (rgba: Buffer, width: number, height: number) => Buffer;
  isLikelyMaskOrHelperPath?: (path: string) => boolean;
  hasPreviewFallback?: boolean;
  maxCanvasDim?: number;
  wireProps?: Props;
}
