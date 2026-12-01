export type SrcFormat = 'jpeg' | 'png' | 'gif' | 'webp' | 'svg' | 'bmp' | 'avif';

export type OutFormat = 'jpeg' | 'png' | 'webp' | 'gif' | 'svg';

export type FitMode = 'contain' | 'cover' | 'pad';

export interface ResizeOptions {
  enabled: boolean;
  width: number | null;
  height: number | null;
  lockRatio: boolean;
  fit: FitMode;
  padColor: string;
  allowUpscale: boolean;
}

export interface CompressOptions {
  mode: 'quality' | 'target';
  quality: number;
  targetKB: number;
  outFormat: 'original' | OutFormat;
  background: string;
}

export interface SourceMeta {
  width: number;
  height: number;
  format: SrcFormat;
  isAnimated: boolean;
  frameCount: number;
  bytes: number;
}

export interface CompressResult {
  blob: Blob;
  width: number;
  height: number;
  format: OutFormat;
  qualityUsed: number | null;
  attempts: number;
  hitTarget: boolean;
  frames: number;
  suggestWebp?: boolean;
}

export type WorkerRequest = {
  id: string;
  file: File;
  resize: ResizeOptions;
  compress: CompressOptions;
};

export type WorkerMessage =
  | { id: string; type: 'progress'; percent: number; note: string }
  | { id: string; type: 'meta'; meta: SourceMeta }
  | { id: string; type: 'done'; result: CompressResult }
  | { id: string; type: 'error'; message: string };

export const DEFAULT_RESIZE: ResizeOptions = {
  enabled: false,
  width: null,
  height: null,
  lockRatio: true,
  fit: 'contain',
  padColor: '#ffffff',
  allowUpscale: false,
};

export const DEFAULT_COMPRESS: CompressOptions = {
  mode: 'target',
  quality: 0.78,
  targetKB: 100,
  outFormat: 'original',
  background: '#ffffff',
};

export const FORMAT_LABEL: Record<string, string> = {
  jpeg: 'JPG',
  png: 'PNG',
  gif: 'GIF',
  webp: 'WebP',
  svg: 'SVG',
  bmp: 'BMP',
  avif: 'AVIF',
};

export const MIME_OF: Record<OutFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
};

export const EXT_OF: Record<OutFormat, string> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  gif: 'gif',
  svg: 'svg',
};

export type ItemStatus = 'queued' | 'working' | 'done' | 'error';

export interface ImageItem {
  id: string;
  file: File;
  previewUrl: string;
  status: ItemStatus;
  progress: number;
  note: string;
  result?: CompressResult;
  outUrl?: string;
  error?: string;
  srcW: number;
  srcH: number;
  format: string;
}

export function detectFormat(file: File): SrcFormat | null {
  const t = file.type.toLowerCase();
  if (t === 'image/jpeg' || t === 'image/jpg') return 'jpeg';
  if (t === 'image/png') return 'png';
  if (t === 'image/gif') return 'gif';
  if (t === 'image/webp') return 'webp';
  if (t === 'image/svg+xml') return 'svg';
  if (t === 'image/bmp') return 'bmp';
  if (t === 'image/avif') return 'avif';
  const ext = file.name.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'jpeg';
    case 'png':
      return 'png';
    case 'gif':
      return 'gif';
    case 'webp':
      return 'webp';
    case 'svg':
      return 'svg';
    case 'bmp':
      return 'bmp';
    case 'avif':
      return 'avif';
    default:
      return null;
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function replaceExt(name: string, ext: string): string {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  return `${base}.${ext}`;
}
