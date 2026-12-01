import type { ResizeOptions } from './types';

export interface Layout {
  outW: number;
  outH: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export function computeLayout(srcW: number, srcH: number, o: ResizeOptions): Layout {
  const identity: Layout = { outW: srcW, outH: srcH, dx: 0, dy: 0, dw: srcW, dh: srcH };
  if (!o.enabled) return identity;

  let W = o.width && o.width > 0 ? Math.round(o.width) : null;
  let H = o.height && o.height > 0 ? Math.round(o.height) : null;
  if (!W && !H) return identity;

  const ratio = srcW / srcH;

  if (o.lockRatio || W === null || H === null) {
    let w: number = W ?? 0;
    let h: number = H ?? 0;
    if (w > 0 && h <= 0) h = Math.round(w / ratio);
    else if (h > 0 && w <= 0) w = Math.round(h * ratio);
    else if (w > 0 && h > 0) h = Math.round(w / ratio);

    if (!o.allowUpscale) {
      if (w > srcW) {
        w = srcW;
        h = Math.round(w / ratio);
      }
      if (h > srcH) {
        h = srcH;
        w = Math.round(h * ratio);
      }
    }
    w = Math.max(1, w);
    h = Math.max(1, h);
    return { outW: w, outH: h, dx: 0, dy: 0, dw: w, dh: h };
  }

  let outW = W;
  let outH = H;
  if (!o.allowUpscale && o.fit !== 'cover') {
    outW = Math.min(outW, srcW);
    outH = Math.min(outH, srcH);
  }
  outW = Math.max(1, outW);
  outH = Math.max(1, outH);

  const scale =
    o.fit === 'cover' ? Math.max(outW / srcW, outH / srcH) : Math.min(outW / srcW, outH / srcH);

  const dw = srcW * scale;
  const dh = srcH * scale;
  return { outW, outH, dx: (outW - dw) / 2, dy: (outH - dh) / 2, dw, dh };
}

export function aspectLabel(w: number, h: number): string {
  const g = (a: number, b: number): number => (b ? g(b, a % b) : a);
  const d = g(Math.round(w), Math.round(h)) || 1;
  const aw = Math.round(w / d);
  const ah = Math.round(h / d);
  if (aw > 40 || ah > 40) return (w / h).toFixed(2) + ' : 1';
  return `${aw} : ${ah}`;
}
