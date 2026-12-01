const BISECT_STEPS = 9;
const TOLERANCE = 0.97;
const MIN_Q = 0.02;

export interface BisectResult {
  blob: Blob;
  q: number;
  hit: boolean;
  attempts: number;
}

export async function bisectQuality(
  make: (q: number) => Promise<Blob>,
  target: number,
  onStep?: (attempt: number, size: number) => void
): Promise<BisectResult> {
  let attempts = 0;

  const top = await make(1);
  attempts++;
  onStep?.(attempts, top.size);
  if (top.size <= target) return { blob: top, q: 1, hit: true, attempts };

  let lo = MIN_Q;
  let hi = 1;
  let best: { blob: Blob; q: number } | null = null;

  for (let i = 0; i < BISECT_STEPS; i++) {
    const mid = (lo + hi) / 2;
    const blob = await make(mid);
    attempts++;
    onStep?.(attempts, blob.size);

    if (blob.size <= target) {
      if (!best || blob.size > best.blob.size) best = { blob, q: mid };
      lo = mid;
      if (blob.size >= target * TOLERANCE) break;
    } else {
      hi = mid;
    }
  }

  if (!best) {
    const last = await make(MIN_Q);
    attempts++;
    return { blob: last, q: MIN_Q, hit: last.size <= target, attempts };
  }
  return { blob: best.blob, q: best.q, hit: true, attempts };
}

export interface ShrinkResult {
  blob: Blob;
  scale: number;
  attempts: number;
}

export async function shrinkToTarget(
  build: (scale: number) => Promise<Blob>,
  target: number,
  maxRounds = 5
): Promise<ShrinkResult> {
  let scale = 1;
  let blob = await build(scale);
  let attempts = 1;
  if (blob.size <= target) return { blob, scale, attempts };

  for (let i = 0; i < maxRounds; i++) {
    const ratio = Math.sqrt(target / blob.size) * 0.94;
    scale = Math.max(0.03, Math.min(0.95, scale * ratio));
    blob = await build(scale);
    attempts++;
    if (blob.size <= target || scale <= 0.035) break;
  }
  return { blob, scale, attempts };
}
