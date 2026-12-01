# Squeeze Image Compressor

纯浏览器端的图片压缩工具。所有压缩、缩放、编码都在本地 Web Worker 里完成，图片不上传服务器，断网也能用。

## 支持格式

- 输入：JPEG / PNG / WebP / GIF / BMP / AVIF / SVG
- 输出：JPEG / PNG / WebP / GIF / SVG

## 核心能力

- **质量模式**：直接指定质量参数编码。
- **目标体积模式**：先按最高质量编码一次，再用二分搜索在质量区间内快速收敛，压到不超过设定体积；质量到底仍超标时自动按比例缩尺寸重试。
- **GIF 动图**：逐帧解码 → 重新量化调色板 → 重新编码，保留动画；极端情况下降帧率逼近目标体积。
- **SVG**：走 svgo 路线，清理元数据、合并冗余节点、降低坐标精度，改尺寸只改宽高属性，画面保持锐利。
- **批量处理**：多张图并行，实时进度。
- **尺寸调整**：contain / cover / pad 三种适配模式，可选锁定比例、允许放大。
- **格式转换**：可统一转出为指定格式，透明区域可指定背景色。

## 技术栈

Next.js 15（静态导出）+ React 19 + TypeScript。压缩逻辑在 `workers/img.worker.ts`，不依赖后端。

## 本地运行

```bash
npm install
npm run dev        # 开发
npm run build      # 静态导出到 out/
npm run preview    # 预览构建产物
```

## 目录结构

```
app/          页面、全局样式
components/   压缩器 UI、对比弹窗、示例对比
lib/          压缩引擎、目标体积搜索、GIF/ZIP/SVG 处理
workers/      Web Worker 压缩管线
public/       示例图
```

## 隐私

不收集、不上传任何图片。无后端，无追踪，全部计算留在浏览器。
