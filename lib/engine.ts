import { computeLayout } from './layout';
import { bisectQuality, shrinkToTarget } from './target';
import { loadSvgImage, optimizeSvgText, parseSvg, rasterizeSvg } from './svg';
import {
  detectFormat,
  type CompressOptions,
  type CompressResult,
  type OutFormat,
  type ResizeOptions,
  type WorkerRequest,
  type WorkerMessage,
} from './types';

export type ProgressFn = (percent: number, note: string) => void;

interface QueueItem {
  req: WorkerRequest;
  onProgress: ProgressFn;
  resolve: (r: CompressResult) => void;
  reject: (e: Error) => void;
}

class WorkerPool {
  private idle: Worker[] = [];
  private all: Worker[] = [];
  private queue: QueueItem[] = [];

  constructor(private size: number) {
    for (let i = 0; i < size; i++) {
      const w = new Worker(new URL('../workers/img.worker.ts', import.meta.url));
      w.onmessage = () => {};
      this.all.push(w);
      this.idle.push(w);
    }
  }

  run(req: WorkerRequest, onProgress: ProgressFn): Promise<CompressResult> {
    return new Promise((resolve, reject) => {
      this.queue.push({ req, onProgress, resolve, reject });
      this.dispatch();
    });
  }

  private dispatch() {
    while (this.idle.length > 0 && this.queue.length > 0) {
      const worker = this.idle.pop()!;
      const item = this.queue.shift()!;
      this.attach(worker, item);
    }
  }

  private attach(worker: Worker, item: QueueItem) {
    const done = () => {
      worker.onmessage = null;
      worker.onerror = null;
      this.idle.push(worker);
      this.dispatch();
    };

    worker.onmessage = (ev: MessageEvent<WorkerMessage>) => {
      const msg = ev.data;
      if (msg.id !== item.req.id) return;
      if (msg.type === 'progress') {
        item.onProgress(msg.percent, msg.note);
      } else if (msg.type === 'meta') {
        item.onProgress(10, '已读取图片信息');
      } else if (msg.type === 'done') {
        done();
        item.resolve(msg.result);
      } else if (msg.type === 'error') {
        done();
        item.reject(new Error(msg.message));
      }
    };

    worker.onerror = (ev) => {
      done();
      item.reject(new Error(ev.message || '处理线程异常，请重试'));
    };

    worker.postMessage(item.req);
  }
}

let pool: WorkerPool | null = null;

function getPool(): WorkerPool {
  if (!pool) {
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    pool = new WorkerPool(Math.max(1, Math.min(4, cores - 1)));
  }
  return pool;
}

const uid = () => Math.random().toString(36).slice(2, 10);

export async function processImage(
  file: File,
  resize: ResizeOptions,
  compress: CompressOptions,
  onProgress: ProgressFn
): Promise<CompressResult> {
  const fmt = detectFormat(file);
  if (!fmt) throw new Error('不支持的图片格式，请上传 JPG / PNG / GIF / SVG / WebP');
  if (fmt === 'svg') return guard(file, fmt, resize, compress, await processSvg(file, resize, compress, onProgress));

  const result = await getPool().run({ id: uid(), file, resize, compress }, onProgress);
  return guard(file, fmt, resize, compress, result);
}

/**
 * 压缩工具绝不能输出比原图更大的文件。
 * 当目标体积比原图还大、或重新编码后反而变大时，直接返回原始文件。
 */
function guard(
  file: File,
  fmt: string,
  resize: ResizeOptions,
  compress: CompressOptions,
  result: CompressResult
): CompressResult {
  if (resize.enabled) return result;
  if (result.blob.size < file.size) return result;

  const sameFormat =
    fmt === 'bmp' || fmt === 'avif' ? result.format === 'png' : result.format === fmt;
  if (!sameFormat) return result;

  const targetBytes = Math.round(compress.targetKB * 1024);
  return {
    ...result,
    blob: file,
    qualityUsed: null,
    attempts: result.attempts,
    hitTarget: compress.mode !== 'target' || file.size <= targetBytes,
  };
}

function aggressiveRound(svg: string, precision: number): string {
  const factor = Math.pow(10, precision);
  return svg.replace(/(-?\d*\.\d{2,})/g, (m) => String(Math.round(parseFloat(m) * factor) / factor));
}

function stripTitleDesc(svg: string): string {
  return svg
    .replace(/<title[\s\S]*?<\/title>/gi, '')
    .replace(/<desc[\s\S]*?<\/desc>/gi, '');
}

async function processSvg(
  file: File,
  resize: ResizeOptions,
  compress: CompressOptions,
  onProgress: ProgressFn
): Promise<CompressResult> {
  onProgress(8, '解析矢量文件');
  const text = await file.text();
  const doc = parseSvg(text);
  const targetBytes = Math.round(compress.targetKB * 1024);
  const useTarget = compress.mode === 'target' && targetBytes > 0;
  const layout = computeLayout(doc.width, doc.height, resize);
  const outFmt: OutFormat = compress.outFormat === 'original' ? 'svg' : compress.outFormat;

  if (outFmt === 'svg') {
    onProgress(40, '优化矢量结构');
    const size = { width: layout.outW, height: layout.outH };
    let optimized = optimizeSvgText(text, size);
    let blob = new Blob([optimized], { type: 'image/svg+xml' });

    if (useTarget && blob.size > targetBytes) {
      onProgress(60, '降低数值精度');
      optimized = stripTitleDesc(optimizeSvgText(text, size));
      optimized = aggressiveRound(optimized, 1);
      blob = new Blob([optimized], { type: 'image/svg+xml' });
    }

    if (useTarget && blob.size > targetBytes) {
      onProgress(75, '移除描述与命名空间');
      optimized = optimized.replace(/xmlns:[a-z]+="[^"]*"/g, '');
      blob = new Blob([optimized], { type: 'image/svg+xml' });
    }

    return {
      blob,
      width: layout.outW,
      height: layout.outH,
      format: 'svg',
      qualityUsed: null,
      attempts: 2,
      hitTarget: !useTarget || blob.size <= targetBytes,
      frames: 1,
    };
  }

  if (outFmt === 'gif') {
    throw new Error('SVG 是矢量图，导出 GIF 没有意义，请选择 PNG 或 WebP');
  }

  onProgress(30, '渲染矢量图');
  const renderText = optimizeSvgText(text);
  const img = await loadSvgImage(renderText, doc.width, doc.height);
  const bg = compress.background;

  onProgress(50, '编码位图');

  if (!useTarget) {
    const blob = await rasterizeSvg(img, layout.outW, layout.outH, outFmt, compress.quality, bg);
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

  const res = await bisectQuality(
    (q) => rasterizeSvg(img, layout.outW, layout.outH, outFmt, q, bg),
    targetBytes,
    (attempt) => onProgress(50 + attempt * 5, `逼近目标体积 · 第 ${attempt} 次编码`)
  );

  if (res.hit) {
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

  const shrink = await shrinkToTarget(async (scale) => {
    if (scale >= 1) return res.blob;
    const w = Math.max(1, Math.round(layout.outW * scale));
    const h = Math.max(1, Math.round(layout.outH * scale));
    return rasterizeSvg(img, w, h, outFmt, res.q, bg);
  }, targetBytes);

  const dims =
    shrink.scale >= 1
      ? { w: layout.outW, h: layout.outH }
      : {
          w: Math.max(1, Math.round(layout.outW * shrink.scale)),
          h: Math.max(1, Math.round(layout.outH * shrink.scale)),
        };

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
