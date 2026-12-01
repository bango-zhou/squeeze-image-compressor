import { MIME_OF, type OutFormat } from './types';

export interface SvgDoc {
  text: string;
  width: number;
  height: number;
}

function parseLength(v: string | null): number | null {
  if (!v) return null;
  const n = parseFloat(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function parseSvg(text: string): SvgDoc {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName === 'parsererror') {
    throw new Error('SVG 文件解析失败，可能不是有效的矢量文件');
  }

  let w = parseLength(root.getAttribute('width'));
  let h = parseLength(root.getAttribute('height'));

  const vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  if (vb.length === 4 && vb.every((n) => Number.isFinite(n))) {
    if (!w && !h) {
      w = vb[2];
      h = vb[3];
    } else if (!w && h) {
      w = (h * vb[2]) / vb[3];
    } else if (w && !h) {
      h = (w * vb[3]) / vb[2];
    }
  }

  if (!w || !h) {
    w = 300;
    h = 150;
  }

  return { text, width: Math.round(w), height: Math.round(h) };
}

function roundAttrNumbers(text: string, precision = 2): string {
  const factor = Math.pow(10, precision);
  return text.replace(
    /\b(d|points|transform|stroke-dasharray)="([^"]*)"/g,
    (_m, attr: string, value: string) => {
      const cleaned = value.replace(/-?\d*\.\d{3,}/g, (num) => {
        const n = Math.round(parseFloat(num) * factor) / factor;
        return String(n);
      });
      return `${attr}="${cleaned}"`;
    }
  );
}

const DROP_TAGS = ['metadata', 'sodipodi:namedview'];

function stripNodes(text: string): string {
  let out = text;
  out = out.replace(/<!--[\s\S]*?-->/g, '');
  out = out.replace(/<\?xml[\s\S]*?\?>/g, '');
  out = out.replace(/<!DOCTYPE[\s\S]*?>/gi, '');
  for (const tag of DROP_TAGS) {
    const re = new RegExp(`<${tag}[\\s\\S]*?</${tag}>`, 'g');
    out = out.replace(re, '');
    const selfRe = new RegExp(`<${tag}[^>]*/>`, 'g');
    out = out.replace(selfRe, '');
  }
  out = out.replace(/<g[^>]*>\s*<\/g>/g, '');
  return out;
}

function stripEditorAttrs(text: string): string {
  return text
    .replace(/\s+data-name="[^"]*"/g, '')
    .replace(/\s+id="(?:Layer|path|Path|XMLID|SVGID|_\d+)[^"]*"/g, '')
    .replace(/\s+(?:inkscape|sodipodi|i|graph|sketch|figma):[\w-]+="[^"]*"/g, '')
    .replace(/\s+xml:space="preserve"/g, '');
}

export function optimizeSvgText(input: string, target?: { width: number; height: number }): string {
  const doc = new DOMParser().parseFromString(input, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName === 'parsererror') return input;

  if (target) {
    root.setAttribute('width', String(target.width));
    root.setAttribute('height', String(target.height));
  }

  let out = new XMLSerializer().serializeToString(root);
  out = stripNodes(out);
  out = stripEditorAttrs(out);
  out = roundAttrNumbers(out, 2);
  out = out.replace(/>\s+</g, '><');
  return out.trim();
}

export async function loadSvgImage(text: string, width: number, height: number): Promise<HTMLImageElement> {
  const withSize = text.includes('width=')
    ? text
    : text.replace('<svg', `<svg width="${width}" height="${height}"`);
  const blob = new Blob([withSize], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('SVG 无法渲染，可能引用了外部资源或存在脚本'));
      img.src = url;
    });
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
}

export async function rasterizeSvg(
  img: HTMLImageElement,
  outW: number,
  outH: number,
  format: OutFormat,
  quality: number,
  background: string
): Promise<Blob> {
  const cv = document.createElement('canvas');
  cv.width = outW;
  cv.height = outH;
  const ctx = cv.getContext('2d')!;
  if (format === 'jpeg') {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, outW, outH);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, outW, outH);

  const blob = await new Promise<Blob | null>((resolve) =>
    cv.toBlob(resolve, MIME_OF[format], format === 'png' ? undefined : quality)
  );
  if (!blob) throw new Error('导出失败，请重试');
  return blob;
}
