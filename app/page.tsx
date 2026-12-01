import fs from 'node:fs';
import path from 'node:path';
import Compressor from '@/components/Compressor';
import SampleCompare from '@/components/SampleCompare';

/** 构建期读取示例图真实体积，避免页面数字和文件对不上 */
function sampleBytes(name: string): number {
  try {
    return fs.statSync(path.join(process.cwd(), 'public', 'samples', name)).size;
  } catch {
    return 0;
  }
}

const FAQ = [
  {
    q: '图片会被上传到服务器吗？',
    a: '不会。所有压缩、缩放、编码都在你的浏览器里完成，图片不会离开你的设备。断网也能用。',
  },
  {
    q: '目标体积模式怎么工作？',
    a: '先按最高质量编码一次，再用二分搜索在质量区间内快速收敛，压到不超过你设定的体积为止。如果质量到底仍超标，会自动按比例缩小尺寸重试。',
  },
  {
    q: 'GIF 动图压缩后会丢动画吗？',
    a: '不会。GIF 会逐帧解码后重新量化调色板并重新编码，动画保留。极端情况下会把帧率减半来逼近目标体积，页面上会标出实际帧数。',
  },
  {
    q: 'SVG 压缩和位图有什么不同？',
    a: 'SVG 是矢量图，压缩方式是清理元数据、合并冗余节点、降低坐标精度，而不是降低分辨率。改尺寸只改宽高属性，画面依然锐利。',
  },
  {
    q: '支持多大的文件？',
    a: '单张建议 50MB 以内。超大 GIF（超过 400 帧）会先提示降低帧率，避免浏览器内存溢出。',
  },
];

export default function Home() {
  return (
    <div className="shell">
      <header className="site-header">
        <div className="brand">
          <span className="brand-mark">S</span>
          <span>Squeeze</span>
        </div>
        <span className="privacy-pill">
          <span className="dot" />
          本地处理 · 图片不上传
        </span>
      </header>

      <section className="hero">
        <h1>把图片压到你要的体积，不是「大概小一点」</h1>
        <p>
          输入 100KB，就给你 98KB。支持 JPG、PNG、GIF、SVG，可批量、可改尺寸与比例，全程不离开你的浏览器。
        </p>
      </section>

      <Compressor />

      <SampleCompare
        beforeSrc="/samples/before.jpg"
        afterSrc="/samples/after.jpg"
        beforeBytes={sampleBytes('before.jpg')}
        afterBytes={sampleBytes('after.jpg')}
        width={1536}
        height={946}
      />

      <section className="features">
        <div className="feature">
          <h3>目标体积，不是玄学</h3>
          <p>二分搜索质量与尺寸组合，压到刚好卡在限制以下，不用反复试。</p>
        </div>
        <div className="feature">
          <h3>四种格式都认</h3>
          <p>位图走多级降采样，GIF 逐帧重编码保住动画，SVG 只优化结构不改分辨率。</p>
        </div>
        <div className="feature">
          <h3>不传服务器</h3>
          <p>全部在浏览器里跑。没有上传等待，没有隐私顾虑，断网也能压。</p>
        </div>
      </section>

      <section style={{ padding: '24px 0 8px', maxWidth: 720 }}>
        <h2 style={{ fontSize: 20, fontWeight: 620, letterSpacing: '-0.01em', marginBottom: 16 }}>
          常见问题
        </h2>
        {FAQ.map((f) => (
          <details key={f.q} style={{ padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 550, fontSize: 14.5 }}>{f.q}</summary>
            <p style={{ margin: '8px 0 0', color: 'var(--muted)', fontSize: 13.5 }}>{f.a}</p>
          </details>
        ))}
      </section>

      <footer className="site-footer">
        <span>Squeeze — 浏览器端图片压缩</span>
        <span>JPG · PNG · GIF · SVG · WebP</span>
      </footer>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: FAQ.map((f) => ({
              '@type': 'Question',
              name: f.q,
              acceptedAnswer: { '@type': 'Answer', text: f.a },
            })),
          }),
        }}
      />
    </div>
  );
}
