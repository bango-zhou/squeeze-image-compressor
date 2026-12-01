import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import { parseGIF, decompressFrames } from 'gifuct-js';
import { computeLayout, type Layout } from '../lib/layout';
import { bisectQuality, shrinkToTarget } from '../lib/target';
import {
  detectFormat,
  MIME_OF,
  type CompressOptions,
  type CompressResult,
  type OutFormat,
  type ResizeOptions,
  type SrcFormat,
  type WorkerMessage,
  type WorkerRequest,
} from '../lib/types';

const MAX_GIF_FRAMES = 400;
const MAX_GIF_PIXELS = 260_000_000;

const post = (msg: WorkerMessage) => (self as unknown as Worker).postMessage(msg);

interface GifFrameData {
  canvas: OffscreenCanvas;
  delay: number;
}

interface Decoded {
  width: number;
  height: number;
  bitmap: ImageBitmap;
  gifFrames: GifFrameData[] | null;
  frameCount: number;
}

function resolveOutFormat(src: SrcFormat, pref: CompressOptions['outFormat']): OutFormat {
  if (pref === 'original') return src === 'bmp' || src === 'avif' ? 'png' : (src as OutFormat);
  return pref;
}

function drawShrunk(
  ctx: OffscreenCanvasRenderingContext2D,
  src: ImageBitmap,
  srcW: number,
  srcH: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number
) {
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  let curW = srcW;
  let curH = srcH;
  let cur: ImageBitmap | OffscreenCanvas = src;

  while (curW / 2 >= dw && curH / 2 >= dh && curW > 2 && curH > 2) {
    const next = new OffscreenCanvas(
      Math.max(1, Math.round(curW / 2)),
      Math.max(1, Math.round(curH / 2))
    );
    const c2 = next.getContext('2d')!;
    c2.imageSmoothingEnabled = true;
    c2.imageSmoothingQuality = 'high';
    c2.drawImage(cur as CanvasImageSource, 0, 0, next.width, next.height);
    cur = next;
    curW = next.width;
    curH = next.height;
  }

  ctx.drawImage(cur as CanvasImageSource, 0, 0, curW, curH, dx, dy, dw, dh);
}

function paintBackground(ctx: OffscreenCanvasRenderingContext2D, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
}

async function decodeGif(buffer: ArrayBuffer): Promise<{ frames: GifFrameData[]; width: number; height: number }> {
  const gif = parseGIF(buffer);
  const raw = decompressFrames(gif, true);
  if (!raw.length) throw new Error('GIF 解析失败，文件可能已损坏');

  const width = gif.lsd.width;
  const height = gif.lsd.height;
  if (raw.length > MAX_GIF_FRAMES) {
    throw new Error(`GIF 共 ${raw.length} 帧，超过处理上限，请先降低帧率`);
  }
  if (width * height * raw.length > MAX_GIF_PIXELS) {
    throw new Error('GIF 尺寸过大，请先缩小分辨率再上传');
  }

  const full = new OffscreenCanvas(width, height);
  const fctx = full.getContext('2d', { willReadFrequently: true })!;
  const frames: GifFrameData[] = [];

  let prevDisposal = 0;
  let prevDims: { left: number; top: number; width: number; height: number } | null = null;
  let snapshot: ImageData | null = null;

  for (const f of raw) {
    if (prevDisposal === 2 && prevDims) {
      fctx.clearRect(prevDims.left, prevDims.top, prevDims.width, prevDims.height);
    } else if (prevDisposal === 3 && snapshot) {
      fctx.putImageData(snapshot, 0, 0);
    }

    if (f.disposalType === 3) {
      snapshot = fctx.getImageData(0, 0, width, height);
    }

    const pw = f.dims.width;
    const ph = f.dims.height;
    const tmp = new OffscreenCanvas(pw, ph);
    tmp.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(f.patch), pw, ph), 0, 0);
    fctx.drawImage(tmp, f.dims.left, f.dims.top);

    const cap = new OffscreenCanvas(width, height);
    cap.getContext('2d')!.drawImage(full, 0, 0);

    frames.push({ canvas: cap, delay: Math.max(20, f.delay || 100) });
    prevDisposal = f.disposalType;
    prevDims = f.dims;
  }

  return { frames, width, height };
}

async function decode(file: File, fmt: SrcFormat): Promise<Decoded> {
  if (fmt === 'gif') {
    const buffer = await file.arrayBuffer();
    const g = await decodeGif(buffer);
    const bitmap = await createImageBitmap(g.frames[0].canvas);
    return {
      width: g.width,
      height: g.height,
      bitmap,
      gifFrames: g.frames,
      frameCount: g.frames.length,
    };
  }

  const bitmap = await createImageBitmap(file);
  return { width: bitmap.width, height: bitmap.height, bitmap, gifFrames: null, frameCount: 1 };
}

async function renderStill(
  decoded: Decoded,
  layout: Layout,
  outFmt: OutFormat,
  opts: CompressOptions,
  resize: ResizeOptions
): Promise<OffscreenCanvas> {
  const cv = new OffscreenCanvas(layout.outW, layout.outH);
  const ctx = cv.getContext('2d', { alpha: true })!;
  const needsBg = outFmt === 'jpeg' || (resize.enabled && resize.fit === 'pad');
  if (needsBg) {
    paintBackground(ctx, layout.outW, layout.outH, outFmt === 'jpeg' ? opts.background : resize.padColor);
  }
  drawShrunk(ctx, decoded.bitmap, decoded.width, decoded.height, layout.dx, layout.dy, layout.dw, layout.dh);
  return cv;
}

function encodeGif(
  frames: GifFrameData[],
  outW: number,
  outH: number,
  maxColors: number,
  frameStep: number
): Uint8Array {
  const enc = GIFEncoder();
  const picked = frames.filter((_, i) => i % frameStep === 0);

  for (const fr of picked) {
    const cv = new OffscreenCanvas(outW, outH);
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(fr.canvas, 0, 0, outW, outH);

    const data = ctx.getImageData(0, 0, outW, outH).data;
    const palette = quantize(data, Math.max(2, Math.min(256, maxColors)), { format: 'rgb444' });
    const index = applyPalette(data, palette, 'rgb444');

    enc.writeFrame(index, outW, outH, {
      palette,
      delay: Math.max(20, Math.round((fr.delay * frameStep) / 10) * 10),
      dispose: 2,
    });
  }

  enc.finish();
  return enc.bytes();
}

function gifBytesToBlob(bytes: Uint8Array): Blob {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return new Blob([buffer], { type: 'image/gif' });
}

function scaledDims(layout: Layout, scale: number) {
  if (scale >= 1) return { w: layout.outW, h: layout.outH };
  return {
    w: Math.max(1, Math.round(layout.outW * scale)),
    h: Math.max(1, Math.round(layout.outH * scale)),
  };
}

async function run(req: WorkerRequest): Promise<CompressResult> {
  const { file, resize, compress, id } = req;
  const fmt = detectFormat(file);
  if (!fmt) throw new Error('不支持的图片格式');
  if (fmt === 'svg') throw new Error('SVG 需要主线程处理');

  const outFmt = resolveOutFormat(fmt, compress.outFormat);
  const progress = (percent: number, note: string) =>
    post({ id, type: 'progress', percent: Math.min(99, Math.round(percent)), note });

  progress(6, '解码图片');
  const decoded = await decode(file, fmt);

  post({
    id,
    type: 'meta',
    meta: {
      width: decoded.width,
      height: decoded.height,
      format: fmt,
      isAnimated: decoded.frameCount > 1,
      frameCount: decoded.frameCount,
      bytes: file.size,
    },
  });

  const layout = computeLayout(decoded.width, decoded.height, resize);
  const targetBytes = Math.round(compress.targetKB * 1024);
  const useTarget = compress.mode === 'target' && targetBytes > 0;

  if (outFmt === 'gif') {
    return runGif({ decoded, layout, useTarget, targetBytes, progress });
  }

  progress(18, '缩放与渲染');

  if (outFmt === 'png') {
    const rendered = await renderStill(decoded, layout, outFmt, compress, resize);
    const base = await rendered.convertToBlob({ type: 'image/png' });

    if (!useTarget || base.size <= targetBytes) {
      return {
        blob: base,
        width: layout.outW,
        height: layout.outH,
        format: 'png',
        qualityUsed: null,
        attempts: 1,
        hitTarget: true,
        frames: 1,
      };
    }

    progress(45, 'PNG 无法调质量，改用降尺寸');

    let suggestWebp = false;
    try {
      const probe = await rendered.convertToBlob({ type: 'image/webp', quality: 0.82 });
      suggestWebp = probe.size <= targetBytes;
    } catch {
      suggestWebp = false;
    }

    const shrink = await shrinkToTarget(async (scale) => {
      if (scale >= 1) return base;
      const dims = scaledDims(layout, scale);
      const small = new OffscreenCanvas(dims.w, dims.h);
      const sctx = small.getContext('2d')!;
      if (resize.enabled && resize.fit === 'pad') paintBackground(sctx, dims.w, dims.h, resize.padColor);
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(rendered, 0, 0, dims.w, dims.h);
      return small.convertToBlob({ type: 'image/png' });
    }, targetBytes);

    const dims = scaledDims(layout, shrink.scale);
    return {
      blob: shrink.blob,
      width: dims.w,
      height: dims.h,
      format: 'png',
      qualityUsed: null,
      attempts: shrink.attempts,
      hitTarget: shrink.blob.size <= targetBytes,
      frames: 1,
      suggestWebp: suggestWebp && shrink.scale < 0.98,
    };
  }

  const rendered = await renderStill(decoded, layout, outFmt, compress, resize);
  const mime = MIME_OF[outFmt];

  if (!useTarget) {
    progress(70, '编码输出');
    const blob = await rendered.convertToBlob({ type: mime, quality: compress.quality });
    return {
      blob,
      width: layout.outW,
      height: layout.outH,
      format: outFmt,
      qualityUsed: compress.quality,
      attempts: 1,
      hitTarget: true,
      frames: 1,
    };
  }

  progress(30, '逼近目标体积');
  const res = await bisectQuality(
    async (q) => rendered.convertToBlob({ type: mime, quality: q }),
    targetBytes,
    (attempt) => progress(30 + attempt * 5, `逼近目标体积 · 第 ${attempt} 次编码`)
  );

  if (!res.hit) {
    progress(88, '质量已到底，降尺寸重试');
    const shrink = await shrinkToTarget(async (scale) => {
      if (scale >= 1) return res.blob;
      const dims = scaledDims(layout, scale);
      const small = new OffscreenCanvas(dims.w, dims.h);
      const sctx = small.getContext('2d')!;
      if (outFmt === 'jpeg') paintBackground(sctx, dims.w, dims.h, compress.background);
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(rendered, 0, 0, dims.w, dims.h);
      return small.convertToBlob({ type: mime, quality: res.q });
    }, targetBytes);

    const dims = scaledDims(layout, shrink.scale);
    return {
      blob: shrink.blob,
      width: dims.w,
      height: dims.h,
      format: outFmt,
      qualityUsed: res.q,
      attempts: res.attempts + shrink.attempts,
      hitTarget: shrink.blob.size <= targetBytes,
      frames: 1,
    };
  }

  return {
    blob: res.blob,
    width: layout.outW,
    height: layout.outH,
    format: outFmt,
    qualityUsed: res.q,
    attempts: res.attempts,
    hitTarget: true,
    frames: 1,
  };
}

async function runGif(args: {
  decoded: Decoded;
  layout: Layout;
  useTarget: boolean;
  targetBytes: number;
  progress: (p: number, n: string) => void;
}): Promise<CompressResult> {
  const { decoded, layout, useTarget, targetBytes, progress } = args;

  let srcFrames = decoded.gifFrames;
  if (!srcFrames) {
    const cv = new OffscreenCanvas(decoded.width, decoded.height);
    cv.getContext('2d')!.drawImage(decoded.bitmap, 0, 0);
    srcFrames = [{ canvas: cv, delay: 100 }];
  }

  progress(20, '重建帧序列');

  if (!useTarget) {
    const bytes = encodeGif(srcFrames, layout.outW, layout.outH, 256, 1);
    return {
      blob: gifBytesToBlob(bytes),
      width: layout.outW,
      height: layout.outH,
      format: 'gif',
      qualityUsed: null,
      attempts: 1,
      hitTarget: true,
      frames: srcFrames.length,
    };
  }

  progress(30, '压缩调色板');
  const paletteSteps = [256, 192, 128, 96, 64, 48, 32, 24, 16, 8];
  let best: { blob: Blob; colors: number; step: number } | null = null;
  let fallback: { blob: Blob; colors: number; step: number } | null = null;
  let attempts = 0;

  for (const colors of paletteSteps) {
    attempts++;
    progress(30 + attempts * 4, `调色板 ${colors} 色`);
    const blob = gifBytesToBlob(encodeGif(srcFrames, layout.outW, layout.outH, colors, 1));
    fallback = { blob, colors, step: 1 };
    if (blob.size <= targetBytes) {
      best = { blob, colors, step: 1 };
      break;
    }
  }

  if (!best) {
    let step = 2;
    const maxStep = Math.max(2, Math.floor(srcFrames.length / 2));
    while (step <= maxStep) {
      attempts++;
      progress(78, `降低帧率 1/${step}`);
      const blob = gifBytesToBlob(encodeGif(srcFrames, layout.outW, layout.outH, 64, step));
      fallback = { blob, colors: 64, step };
      if (blob.size <= targetBytes) {
        best = { blob, colors: 64, step };
        break;
      }
      step *= 2;
    }
  }

  const chosen = best ?? fallback;
  if (!chosen) throw new Error('GIF 编码失败');

  return {
    blob: chosen.blob,
    width: layout.outW,
    height: layout.outH,
    format: 'gif',
    qualityUsed: chosen.colors,
    attempts,
    hitTarget: chosen.blob.size <= targetBytes,
    frames: Math.ceil(srcFrames.length / chosen.step),
  };
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  try {
    const result = await run(req);
    post({ id: req.id, type: 'done', result });
  } catch (err) {
    const message = err instanceof Error ? err.message : '处理失败，请换一张图片试试';
    post({ id: req.id, type: 'error', message });
  }
};
