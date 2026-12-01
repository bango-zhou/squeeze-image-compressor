'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { FORMAT_LABEL, formatBytes, type ImageItem } from '@/lib/types';

interface Props {
  item: ImageItem;
  onClose: () => void;
}

export default function CompareModal({ item, onClose }: Props) {
  const [pos, setPos] = useState(50);
  const [dragging, setDragging] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') setPos((p) => Math.max(0, p - 4));
      if (e.key === 'ArrowRight') setPos((p) => Math.min(100, p + 4));
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const updateFromEvent = useCallback((clientX: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const next = ((clientX - rect.left) / rect.width) * 100;
    setPos(Math.max(0, Math.min(100, next)));
  }, []);

  useEffect(() => {
    if (!dragging) return;
    const move = (e: PointerEvent) => updateFromEvent(e.clientX);
    const up = () => setDragging(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [dragging, updateFromEvent]);

  const result = item.result;
  const beforeSize = item.file.size;
  const afterSize = result?.blob.size ?? beforeSize;
  const saved = beforeSize > 0 ? Math.round(((beforeSize - afterSize) / beforeSize) * 100) : 0;
  const aspect = result && result.height ? result.width / result.height : item.srcW / item.srcH;
  const resized =
    result && (result.width !== item.srcW || result.height !== item.srcH);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div style={{ minWidth: 0 }}>
            <div className="modal-title" title={item.file.name}>
              {item.file.name}
            </div>
            <div className="modal-sub">
              {beforeSize > 0 && `${formatBytes(beforeSize)} → ${formatBytes(afterSize)}`}
              {saved > 0 && <span className="saving" style={{ marginLeft: 8 }}>−{saved}%</span>}
            </div>
          </div>
          <button className="btn ghost" onClick={onClose} aria-label="关闭对比">
            ✕
          </button>
        </div>

        <div
          className="compare-stage"
          ref={stageRef}
          style={{
            aspectRatio: `${aspect}`,
            width: `min(100%, calc(var(--stage-h) * ${aspect}))`,
          }}
          onPointerDown={(e) => {
            setDragging(true);
            updateFromEvent(e.clientX);
          }}
        >
          <img className="compare-img" src={item.outUrl} alt="压缩后" draggable={false} />
          <img
            className="compare-img compare-before"
            src={item.previewUrl}
            alt="原图"
            draggable={false}
            style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
          />

          <span className="compare-tag left">原图</span>
          <span className="compare-tag right">压缩后</span>

          <div className="compare-divider" style={{ left: `${pos}%` }}>
            <div className="compare-knob">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 6l-6 6 6 6M15 6l6 6-6 6" />
              </svg>
            </div>
          </div>
        </div>

        <div className="modal-foot">
          {pos === 50 && !dragging && (
            <p className="compare-tip">拖动中间的分割线对比画质差异，左右方向键可微调</p>
          )}
          <div className="compare-stat">
            <span className="compare-label">原图</span>
            <strong>
              {item.srcW} × {item.srcH}
            </strong>
            <span>{FORMAT_LABEL[item.format] ?? item.format}</span>
            <span>{formatBytes(beforeSize)}</span>
          </div>
          <div className="compare-stat">
            <span className="compare-label">压缩后</span>
            <strong>
              {result?.width} × {result?.height}
            </strong>
            <span>{result ? FORMAT_LABEL[result.format] : '—'}</span>
            <span>{formatBytes(afterSize)}</span>
          </div>
          {resized && (
            <p className="compare-hint">
              尺寸有变化，右侧画面被缩放过，细节差异会比实际更明显。
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
