'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { processImage } from '@/lib/engine';
import { createZip, downloadBlob } from '@/lib/zip';
import { computeLayout } from '@/lib/layout';
import CompareModal from './CompareModal';
import {
  EXT_OF,
  FORMAT_LABEL,
  detectFormat,
  formatBytes,
  replaceExt,
  type CompressOptions,
  type FitMode,
  type ImageItem,
  type ResizeOptions,
} from '@/lib/types';

interface Settings {
  mode: 'target' | 'quality';
  targetKB: number;
  quality: number;
  outFormat: 'original' | 'jpeg' | 'png' | 'webp';
  resizeEnabled: boolean;
  width: number | null;
  height: number | null;
  ratioChoice: 'original' | 'free' | number;
  fit: FitMode;
  padColor: string;
  background: string;
}

const RATIO_PRESETS: { label: string; value: 'original' | 'free' | number }[] = [
  { label: '原始', value: 'original' },
  { label: '1:1', value: 1 },
  { label: '4:3', value: 4 / 3 },
  { label: '3:2', value: 3 / 2 },
  { label: '16:9', value: 16 / 9 },
  { label: '9:16', value: 9 / 16 },
  { label: '自由', value: 'free' },
];

const PRESETS = [50, 100, 200, 500];

const uid = () => Math.random().toString(36).slice(2, 10);

function toResize(s: Settings, srcW: number, srcH: number): ResizeOptions {
  const origRatio = srcW && srcH ? srcW / srcH : 1;
  let width = s.width;
  let height = s.height;

  if (s.ratioChoice !== 'free' && s.ratioChoice !== 'original') {
    const ratio = s.ratioChoice;
    if (width) height = Math.max(1, Math.round(width / ratio));
    else if (height) width = Math.max(1, Math.round(height * ratio));
  } else if (s.ratioChoice === 'original') {
    if (width && !height) height = Math.max(1, Math.round(width / origRatio));
    else if (height && !width) width = Math.max(1, Math.round(height * origRatio));
  }

  return {
    enabled: s.resizeEnabled,
    width,
    height,
    lockRatio: false,
    fit: s.fit,
    padColor: s.padColor,
    allowUpscale: false,
  };
}

function toCompress(s: Settings): CompressOptions {
  return {
    mode: s.mode,
    quality: s.quality,
    targetKB: s.targetKB,
    outFormat: s.outFormat,
    background: s.background,
  };
}

export default function Compressor() {
  const [items, setItems] = useState<ImageItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [comparing, setComparing] = useState<string | null>(null);
  const [zipping, setZipping] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef<ImageItem[]>([]);
  const runningRef = useRef<Set<string>>(new Set());

  const [settings, setSettings] = useState<Settings>({
    mode: 'target',
    targetKB: 100,
    quality: 0.78,
    outFormat: 'original',
    resizeEnabled: false,
    width: null,
    height: null,
    ratioChoice: 'original',
    fit: 'contain',
    padColor: '#ffffff',
    background: '#ffffff',
  });

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const runOne = useCallback(async (item: ImageItem, s: Settings) => {
    if (runningRef.current.has(item.id)) return;
    runningRef.current.add(item.id);

    setItems((prev) =>
      prev.map((i) =>
        i.id === item.id ? { ...i, status: 'working', progress: 2, note: '准备中', error: undefined } : i
      )
    );

    try {
      let metaW = item.srcW;
      let metaH = item.srcH;

      const result = await processImage(
        item.file,
        toResize(s, metaW, metaH),
        toCompress(s),
        (percent, note) => {
          setItems((prev) =>
            prev.map((i) => (i.id === item.id ? { ...i, progress: percent, note } : i))
          );
        }
      );

      const outUrl = URL.createObjectURL(result.blob);
      setItems((prev) =>
        prev.map((i) => {
          if (i.id !== item.id) return i;
          if (i.outUrl) URL.revokeObjectURL(i.outUrl);
          return {
            ...i,
            status: 'done',
            progress: 100,
            note: '',
            result,
            outUrl,
            srcW: metaW || i.srcW,
            srcH: metaH || i.srcH,
          };
        })
      );
    } catch (e) {
      const message = e instanceof Error ? e.message : '处理失败';
      setItems((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, status: 'error', error: message, note: '' } : i))
      );
    } finally {
      runningRef.current.delete(item.id);
    }
  }, []);

  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files).filter((f) => detectFormat(f) !== null);
      if (!list.length) return;

      const created: ImageItem[] = [];
      for (const file of list) {
        const previewUrl = URL.createObjectURL(file);
        let srcW = 0;
        let srcH = 0;
        try {
          const bmp = await createImageBitmap(file);
          srcW = bmp.width;
          srcH = bmp.height;
          bmp.close?.();
        } catch {
          srcW = 0;
          srcH = 0;
        }
        if (!srcW) {
          srcW = 1;
          srcH = 1;
        }
        created.push({
          id: uid(),
          file,
          previewUrl,
          status: 'queued',
          progress: 0,
          note: '',
          srcW,
          srcH,
          format: detectFormat(file) ?? 'png',
        });
      }

      setItems((prev) => [...prev, ...created]);
      const snapshot = settings;
      created.forEach((item) => void runOne(item, snapshot));
    },
    [runOne, settings]
  );

  const settingsKey = JSON.stringify(settings);

  useEffect(() => {
    const current = itemsRef.current;
    if (!current.length) return;
    const timer = setTimeout(() => {
      current.forEach((item) => void runOne(item, settings));
    }, 420);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsKey]);

  useEffect(() => {
    return () => {
      itemsRef.current.forEach((i) => {
        URL.revokeObjectURL(i.previewUrl);
        if (i.outUrl) URL.revokeObjectURL(i.outUrl);
      });
    };
  }, []);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) void addFiles(e.dataTransfer.files);
  };

  const removeItem = (id: string) => {
    setItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        if (target.outUrl) URL.revokeObjectURL(target.outUrl);
      }
      return prev.filter((i) => i.id !== id);
    });
  };

  const clearAll = () => {
    items.forEach((i) => {
      URL.revokeObjectURL(i.previewUrl);
      if (i.outUrl) URL.revokeObjectURL(i.outUrl);
    });
    setItems([]);
  };

  const downloadOne = (item: ImageItem) => {
    if (!item.result || !item.outUrl) return;
    const ext = EXT_OF[item.result.format];
    downloadBlob(item.result.blob, replaceExt(item.file.name, ext));
  };

  const downloadAll = async () => {
    const done = items.filter((i) => i.result && i.outUrl);
    if (!done.length) return;
    if (done.length === 1) {
      downloadOne(done[0]);
      return;
    }
    setZipping(true);
    try {
      const entries = done.map((i) => ({
        name: replaceExt(i.file.name, EXT_OF[i.result!.format]),
        blob: i.result!.blob,
      }));
      const zip = await createZip(entries);
      downloadBlob(zip, `squeeze-${Date.now()}.zip`);
    } finally {
      setZipping(false);
    }
  };

  const doneCount = items.filter((i) => i.status === 'done').length;
  const totalBefore = items.reduce((acc, i) => acc + i.file.size, 0);
  const totalAfter = items.reduce((acc, i) => acc + (i.result?.blob.size ?? i.file.size), 0);
  const missingTarget = items.filter((i) => i.result && !i.result.hitTarget);

  const firstItem = items[0];
  const previewLayout = useMemo(() => {
    if (!firstItem) return null;
    return computeLayout(
      firstItem.srcW,
      firstItem.srcH,
      toResize(settings, firstItem.srcW, firstItem.srcH)
    );
  }, [firstItem, settings]);

  const ratioOf = (s: Settings) => {
    if (typeof s.ratioChoice === 'number') return s.ratioChoice;
    if (firstItem && firstItem.srcH) return firstItem.srcW / firstItem.srcH;
    return 1;
  };

  const setWidth = (v: number | null) => {
    setSettings((s) => {
      const next = { ...s, width: v };
      if (v && s.ratioChoice !== 'free') next.height = Math.max(1, Math.round(v / ratioOf(s)));
      return next;
    });
  };

  const setHeight = (v: number | null) => {
    setSettings((s) => {
      const next = { ...s, height: v };
      if (v && s.ratioChoice !== 'free') next.width = Math.max(1, Math.round(v * ratioOf(s)));
      return next;
    });
  };

  return (
    <div>
      {items.length === 0 ? (
        <div
          className={`dropzone${dragging ? ' dragging' : ''}`}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <div className="dropzone-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 16V4m0 0L7 9m5-5l5 5" />
              <path d="M20 15v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3" />
            </svg>
          </div>
          <h2>把图片拖进来，或点击选择</h2>
          <p>支持 JPG · PNG · GIF · SVG · WebP，可批量，单张最大 50MB</p>
        </div>
      ) : (
        <div className="workspace">
          <div className="panel settings">
            <div className="panel-head">
              <h3>压缩设置</h3>
            </div>

            <div className="field">
              <label>压缩方式</label>
              <div className="segmented">
                <button
                  className={settings.mode === 'target' ? 'active' : ''}
                  onClick={() => setSettings((s) => ({ ...s, mode: 'target' }))}
                >
                  目标体积
                </button>
                <button
                  className={settings.mode === 'quality' ? 'active' : ''}
                  onClick={() => setSettings((s) => ({ ...s, mode: 'quality' }))}
                >
                  按质量
                </button>
              </div>
            </div>

            {settings.mode === 'target' ? (
              <div className="field">
                <label>压到不超过</label>
                <div className="target-input">
                  <input
                    type="number"
                    min={1}
                    value={settings.targetKB || ''}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, targetKB: Math.max(1, Number(e.target.value) || 1) }))
                    }
                  />
                  <span className="unit">KB</span>
                </div>
                <div className="chips">
                  {PRESETS.map((kb) => (
                    <button
                      key={kb}
                      className={`chip${settings.targetKB === kb ? ' active' : ''}`}
                      onClick={() => setSettings((s) => ({ ...s, targetKB: kb }))}
                    >
                      {kb}KB
                    </button>
                  ))}
                </div>
                <p className="hint">自动搜索质量与尺寸的组合，压到刚好不超标。</p>
              </div>
            ) : (
              <div className="field">
                <label>画质</label>
                <input
                  className="range"
                  type="range"
                  min={10}
                  max={100}
                  value={Math.round(settings.quality * 100)}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, quality: Number(e.target.value) / 100 }))
                  }
                />
                <div className="range-meta">
                  <span>体积更小</span>
                  <span style={{ color: 'var(--text)', fontWeight: 600 }}>
                    {Math.round(settings.quality * 100)}%
                  </span>
                  <span>画质更好</span>
                </div>
              </div>
            )}

            <div className="field">
              <label>输出格式</label>
              <div className="segmented">
                {(
                  [
                    ['original', '原格式'],
                    ['jpeg', 'JPG'],
                    ['webp', 'WebP'],
                    ['png', 'PNG'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    className={settings.outFormat === val ? 'active' : ''}
                    onClick={() => setSettings((s) => ({ ...s, outFormat: val }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="hint">WebP 通常比 JPG 再小 25–35%。</p>
            </div>

            <div className="field">
              <label>
                <input
                  type="checkbox"
                  checked={settings.resizeEnabled}
                  onChange={(e) => setSettings((s) => ({ ...s, resizeEnabled: e.target.checked }))}
                  style={{ marginRight: 8, accentColor: 'var(--accent)' }}
                />
                修改尺寸
              </label>

              {settings.resizeEnabled && (
                <>
                  <div className="dim-row">
                    <input
                      type="number"
                      min={1}
                      placeholder={firstItem ? String(firstItem.srcW) : '宽'}
                      value={settings.width ?? ''}
                      onChange={(e) => setWidth(e.target.value ? Number(e.target.value) : null)}
                    />
                    <span className="dim-x">×</span>
                    <input
                      type="number"
                      min={1}
                      placeholder={firstItem ? String(firstItem.srcH) : '高'}
                      value={settings.height ?? ''}
                      onChange={(e) => setHeight(e.target.value ? Number(e.target.value) : null)}
                    />
                  </div>
                  <div className="chips">
                    {RATIO_PRESETS.map((p) => (
                      <button
                        key={String(p.value)}
                        className={`chip${settings.ratioChoice === p.value ? ' active' : ''}`}
                        onClick={() =>
                          setSettings((s) => {
                            const nextRatio = p.value;
                            const base = s.width ?? firstItem?.srcW ?? null;
                            let width = s.width;
                            let height = s.height;
                            if (typeof nextRatio === 'number') {
                              const w = base ?? 1000;
                              width = w;
                              height = Math.max(1, Math.round(w / nextRatio));
                            }
                            const origRatio =
                              firstItem && firstItem.srcH ? firstItem.srcW / firstItem.srcH : null;
                            const changingShape =
                              typeof nextRatio === 'number' &&
                              origRatio !== null &&
                              Math.abs(nextRatio - origRatio) > 0.01;
                            return {
                              ...s,
                              ratioChoice: nextRatio,
                              width,
                              height,
                              fit: changingShape ? 'cover' : s.fit,
                            };
                          })
                        }
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <div className="chips" style={{ marginTop: 8 }}>
                    {(
                      [
                        ['contain', '等比缩放'],
                        ['cover', '裁切填充'],
                        ['pad', '留白'],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        className={`chip${settings.fit === val ? ' active' : ''}`}
                        onClick={() => setSettings((s) => ({ ...s, fit: val }))}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {previewLayout && (
                    <p className="hint">
                      输出 {previewLayout.outW} × {previewLayout.outH} px
                    </p>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="panel">
            <div className="files-head">
              <span className="count">
                {items.length} 张 · 完成 {doneCount}/{items.length}
                {totalBefore > 0 && doneCount > 0 && (
                  <> · {formatBytes(totalBefore)} → {formatBytes(totalAfter)}</>
                )}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn" onClick={clearAll}>
                  清空
                </button>
                <button
                  className="btn primary"
                  onClick={() => void downloadAll()}
                  disabled={zipping || doneCount === 0}
                >
                  {zipping ? '打包中…' : items.length > 1 ? '全部下载' : '下载'}
                </button>
              </div>
            </div>

            {missingTarget.length > 0 && (
              <div style={{ padding: '0 16px' }}>
                <div className="notice">
                  <span>
                    {missingTarget.length} 张图已压到极限仍未达到目标体积。把输出格式换成 WebP，或调低目标值试试。
                  </span>
                </div>
              </div>
            )}

            <div className="file-list">
              {items.map((item) => (
                <FileRow
                  key={item.id}
                  item={item}
                  onDownload={() => downloadOne(item)}
                  onRemove={() => removeItem(item.id)}
                  onUseWebp={() => setSettings((s) => ({ ...s, outFormat: 'webp' }))}
                  onCompare={() => setComparing(item.id)}
                />
              ))}
            </div>

            <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border)' }}>
              <button className="btn" onClick={() => inputRef.current?.click()}>
                + 继续添加图片
              </button>
            </div>
          </div>
        </div>
      )}

      {(() => {
        const target = items.find((i) => i.id === comparing);
        if (!target || !target.outUrl || !target.result) return null;
        return <CompareModal item={target} onClose={() => setComparing(null)} />;
      })()}

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/gif,image/svg+xml,image/webp,image/bmp"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) void addFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}

function FileRow({
  item,
  onDownload,
  onRemove,
  onUseWebp,
  onCompare,
}: {
  item: ImageItem;
  onDownload: () => void;
  onRemove: () => void;
  onUseWebp: () => void;
  onCompare: () => void;
}) {
  const saved =
    item.result && item.file.size > 0
      ? Math.round(((item.file.size - item.result.blob.size) / item.file.size) * 100)
      : 0;
  const bigger = item.result ? item.result.blob.size > item.file.size : false;

  return (
    <div className="file">
      <button
        className={`thumb${item.status === 'done' ? ' thumb-clickable' : ''}`}
        onClick={item.status === 'done' ? onCompare : undefined}
        title={item.status === 'done' ? '查看压缩前后对比' : undefined}
        aria-label={item.status === 'done' ? '查看压缩前后对比' : undefined}
      >
        <img src={item.previewUrl} alt="" />
        {item.status === 'done' && (
          <span className="thumb-zoom" aria-hidden>
            <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor">
              <path d="M10 4.5L2.5 12 10 19.5V4.5zM14 4.5v15l7.5-7.5L14 4.5z" />
            </svg>
          </span>
        )}
      </button>

      <div style={{ minWidth: 0 }}>
        <div className="file-name" title={item.file.name}>
          {item.file.name}
        </div>

        {item.status === 'error' ? (
          <div className="file-error">{item.error}</div>
        ) : (
          <>
            <div className="file-meta">
              <span>{formatBytes(item.file.size)}</span>
              {item.result && (
                <>
                  <span>→</span>
                  <strong style={{ color: 'var(--text)' }}>{formatBytes(item.result.blob.size)}</strong>
                  {item.result.blob.size !== item.file.size && (
                    <span className={bigger ? 'bigger' : 'saving'}>
                      {bigger ? '+' : '−'}
                      {Math.abs(saved)}%
                    </span>
                  )}
                  <span>
                    {item.result.width}×{item.result.height}
                  </span>
                  <span>{FORMAT_LABEL[item.result.format]}</span>
                  {item.result.format === 'gif' && item.result.qualityUsed && (
                    <span>{item.result.frames} 帧 · {item.result.qualityUsed} 色</span>
                  )}
                </>
              )}
            </div>

            {item.status !== 'done' && (
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${item.progress}%` }} />
              </div>
            )}
            {item.status === 'working' && (
              <div className="file-meta" style={{ fontSize: 12, color: 'var(--faint)' }}>
                {item.note || '处理中…'}
              </div>
            )}
            {item.status === 'done' && item.result && !item.result.hitTarget && (
              <div className="file-meta" style={{ fontSize: 12, color: 'var(--warn)' }}>
                已到极限，建议换 WebP 或调高目标
              </div>
            )}
            {item.status === 'done' && item.result?.suggestWebp && (
              <div className="file-meta" style={{ fontSize: 12, color: 'var(--warn)' }}>
                PNG 压到这个体积要缩尺寸，<button className="link-inline" onClick={onUseWebp}>换 WebP 保持原尺寸</button>
              </div>
            )}
          </>
        )}
      </div>

      <div className="file-actions">
        <button
          className="btn"
          onClick={onCompare}
          disabled={item.status !== 'done'}
          style={{ padding: '8px 11px' }}
        >
          对比
        </button>
        <button className="btn" onClick={onDownload} disabled={item.status !== 'done'}>
          下载
        </button>
        <button className="btn ghost" onClick={onRemove} aria-label="移除">
          ✕
        </button>
      </div>
    </div>
  );
}
