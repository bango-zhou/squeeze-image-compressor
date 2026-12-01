import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '图片压缩 · 精确压到目标体积 — Squeeze',
  description:
    '免费在线图片压缩工具，支持 JPG、PNG、GIF、SVG。直接输入目标体积（如 100KB），自动调整质量与尺寸，压到刚好不超标。可改尺寸与比例，全程在浏览器本地处理，图片不上传。',
  keywords: [
    '图片压缩',
    '在线压缩图片',
    '压到100kb',
    'jpg压缩',
    'png压缩',
    'gif压缩',
    'svg压缩',
    '修改图片尺寸',
    'image compressor',
  ],
  metadataBase: new URL('https://squeeze.image'),
  openGraph: {
    title: '图片压缩 · 精确压到目标体积',
    description: '支持 JPG/PNG/GIF/SVG，输入目标体积自动逼近，图片不上传服务器。',
    type: 'website',
  },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
