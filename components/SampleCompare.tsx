'use client';

import { useCallback, useRef, useState } from 'react';
import { formatBytes } from '@/lib/types';

interface Props {
  beforeSrc: string;
  afterSrc: string;
  beforeBytes: number;
  afterBytes: number;
  width: number;
  height: number;
}

export default function SampleCompare({
  beforeSrc,
  afterSrc,
  beforeBytes,
  afterBytes,
  width,
  height,
}: Props) {
  const [pos, setPos] = useState(50);
  const [dragging, setDragging] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);

  const move = useCallback((clientX: number) => {
    const el = frameRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const next = ((clientX - rect.left) / rect.width) * 100;
    setPos(Math.min(100, Math.max(0, next)));
  }, []);

  const saved = Math.max(0, Math.round((1 - afterBytes / beforeBytes) * 100));

  return (
    <section className="sample">
      <div className="sample-head">
        <h2 className="sample-title">压缩之后，到底差多少</h2>
        <p className="sample-sub">
          这张示例图从 {formatBytes(beforeBytes)} 压到 {formatBytes(afterBytes)}，像素尺寸没变。
          拖中间的分割线，自己比。
        </p>
      </div>

      <div
        className="sample-frame"
        ref={frameRef}
        role="slider"
        tabIndex={0}
        aria-label="拖动查看压缩前后对比"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pos)}
        aria-valuetext={`压缩后显示 ${Math.round(pos)}%`}
        style={{ aspectRatio: `${width} / ${height}` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          move(e.clientX);
        }}
        onPointerMove={(e) => {
          if (!dragging) return;
          move(e.clientX);
        }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setPos((p) => Math.max(0, p - 2));
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            setPos((p) => Math.min(100, p + 2));
          } else if (e.key === 'Home') {
            e.preventDefault();
            setPos(0);
          } else if (e.key === 'End') {
            e.preventDefault();
            setPos(100);
          }
        }}
      >
        <img className="sample-img" src={beforeSrc} alt="压缩前的示例照片" draggable={false} loading="lazy" />
        <div className="sample-top" style={{ clipPath: `inset(0 0 0 ${pos}%)` }}>
          <img className="sample-img" src={afterSrc} alt="压缩后的示例照片" draggable={false} loading="lazy" />
        </div>

        <span className="sample-tag left">原图 {formatBytes(beforeBytes)}</span>
        <span className="sample-tag right">压缩后 {formatBytes(afterBytes)}</span>

        <div className="sample-divider" style={{ left: `${pos}%` }}>
          <span className="sample-knob" aria-hidden>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 6l-4 6 4 6M15 6l4 6-4 6" />
            </svg>
          </span>
        </div>
      </div>

      <div className="sample-stats">
        <div className="sample-stat">
          <span className="k">原图</span>
          <b>{formatBytes(beforeBytes)}</b>
        </div>
        <div className="sample-stat">
          <span className="k">压缩后</span>
          <b>{formatBytes(afterBytes)}</b>
        </div>
        <div className="sample-stat">
          <span className="k">体积</span>
          <b className="save">−{saved}%</b>
        </div>
        <div className="sample-stat">
          <span className="k">尺寸</span>
          <b>
            {width} × {height}
            <span className="keep">不变</span>
          </b>
        </div>
      </div>

      <p className="sample-note">
        质量参数压到最低、体积砍掉 {saved}% 之后就是这样。日常配图、社交发布完全够用；
        只有要印刷或上 4K 大屏时，才值得保留原始文件。
      </p>
    </section>
  );
}
