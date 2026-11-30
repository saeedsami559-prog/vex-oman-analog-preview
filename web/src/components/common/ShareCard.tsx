import { useState } from 'react';
import { createPortal } from 'react-dom';
import qrcode from 'qrcode-generator';
import { useI18n } from '../../i18n';
import { layerPixels, type LayerInput } from '../../lib/mapLayers';

export interface ShareSpec {
  title: string;
  subtitle: string;
  stats: { label: string; value: string }[];
  verdict?: string;
  note: string;
  /** The cell's terrain, an optional 0/1 (or 0..255) overlay, and markers in heightmap pixels. */
  terrain: LayerInput;
  overlay?: { data: Uint8Array; n: number; rgb: [number, number, number] } | null;
  markers: { c: number; r: number; color: string; label?: string }[];
  url: string;
  fileName: string;
}

const W = 1080, H = 1350;

function draw(spec: ShareSpec, rtl: boolean, footer: string, scan: string): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0b1424'); bg.addColorStop(1, '#05080f');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.direction = rtl ? 'rtl' : 'ltr';
  const x0 = rtl ? W - 64 : 64;
  g.textAlign = rtl ? 'right' : 'left';
  g.fillStyle = '#ff8a3d'; g.font = '600 30px system-ui, sans-serif';
  g.fillText('VEX Scout · Oman Analog Explorer', x0, 80);
  g.fillStyle = '#ffffff'; g.font = '700 54px system-ui, sans-serif';
  g.fillText(spec.title, x0, 150, W - 128);
  g.fillStyle = '#9fb3c8'; g.font = '400 30px system-ui, sans-serif';
  g.fillText(spec.subtitle, x0, 196, W - 128);

  // the picture: terrain relief, the overlay, the markers
  const P = 620, px0 = (W - P) / 2, py0 = 230;
  const { n } = spec.terrain;
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = n;
  const tg = tmp.getContext('2d')!;
  const img = tg.createImageData(n, n);
  const rel = layerPixels('relief', spec.terrain);
  if (rel) img.data.set(rel);
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
  if (spec.overlay && spec.overlay.n === n) {
    const [r, gg, b] = spec.overlay.rgb;
    for (let i = 0; i < n * n; i++) {
      const v = spec.overlay.data[i];
      if (!v) continue;
      const a = v === 1 ? 0.55 : 0.35 + (v / 255) * 0.5;
      img.data[i * 4] = img.data[i * 4] * (1 - a) + r * a;
      img.data[i * 4 + 1] = img.data[i * 4 + 1] * (1 - a) + gg * a;
      img.data[i * 4 + 2] = img.data[i * 4 + 2] * (1 - a) + b * a;
    }
  }
  tg.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = true;
  g.save();
  g.beginPath(); g.roundRect(px0, py0, P, P, 28); g.clip();
  g.drawImage(tmp, px0, py0, P, P);
  g.restore();
  g.strokeStyle = 'rgba(160,220,255,0.5)'; g.lineWidth = 3;
  g.beginPath(); g.roundRect(px0, py0, P, P, 28); g.stroke();
  for (const m of spec.markers) {
    const mx = px0 + ((m.c + 0.5) / n) * P, my = py0 + ((m.r + 0.5) / n) * P;
    g.beginPath(); g.arc(mx, my, 16, 0, Math.PI * 2); g.fillStyle = m.color; g.fill();
    g.lineWidth = 5; g.strokeStyle = '#fff'; g.stroke();
  }

  // the numbers
  let y = py0 + P + 70;
  if (spec.verdict) {
    g.fillStyle = '#ffd27a'; g.font = '700 38px system-ui, sans-serif';
    g.fillText(spec.verdict, x0, y, W - 128); y += 60;
  }
  const colW = (W - 128) / 2;
  spec.stats.slice(0, 4).forEach((s, i) => {
    const cx = rtl ? W - 64 - (i % 2) * colW : 64 + (i % 2) * colW;
    const cy = y + Math.floor(i / 2) * 96;
    g.fillStyle = '#9fb3c8'; g.font = '400 26px system-ui, sans-serif';
    g.fillText(s.label, cx, cy, colW - 24);
    g.fillStyle = '#ffffff'; g.font = '700 40px system-ui, sans-serif';
    g.fillText(s.value, cx, cy + 46, colW - 24);
  });

  // QR back to the same place on the site
  const q = qrcode(0, 'M'); q.addData(spec.url); q.make();
  const mc = q.getModuleCount(), Q = 170, cell = Q / (mc + 4);
  const qx = rtl ? 64 : W - 64 - Q, qy = H - 64 - Q;
  g.fillStyle = '#fff'; g.fillRect(qx, qy, Q, Q);
  g.fillStyle = '#000';
  for (let r = 0; r < mc; r++) for (let c = 0; c < mc; c++) if (q.isDark(r, c)) g.fillRect(qx + (c + 2) * cell, qy + (r + 2) * cell, Math.ceil(cell), Math.ceil(cell));
  g.fillStyle = '#9fb3c8'; g.font = '400 22px system-ui, sans-serif';
  const tx = rtl ? W - 64 : 64;
  g.fillText(spec.note, tx, H - 170, W - 128 - Q - 30);
  g.fillText(scan, tx, H - 130, W - 128 - Q - 30);
  g.fillStyle = '#ff8a3d'; g.font = '600 24px system-ui, sans-serif';
  g.fillText(footer, tx, H - 80, W - 128 - Q - 30);
  return cv;
}

/** "Share the result": a picture of the cell with the numbers and a QR code back to this page. */
export default function ShareButton({ spec }: { spec: () => ShareSpec | null }) {
  const { t, lang } = useI18n();
  const [img, setImg] = useState<{ url: string; name: string; text: string } | null>(null);
  const make = () => {
    const s = spec();
    if (!s) return;
    // toDataURL is synchronous: toBlob can wait a long time while the drone keeps the page busy
    setImg({ url: draw(s, lang === 'ar', t('sh.footer'), t('sh.scan')).toDataURL('image/png'), name: s.fileName, text: `${s.title} · ${s.verdict ?? s.subtitle}\n${t('sh.waLine')} ${s.url}` });
  };
  const share = async () => {
    if (!img) return;
    const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
    try {
      const file = new File([await (await fetch(img.url)).blob()], img.name, { type: 'image/png' });
      if (nav.share && nav.canShare?.({ files: [file] })) { await nav.share({ files: [file], title: 'VEX Scout', text: img.text }); return; }
    } catch { /* cancelled or not supported: download instead */ }
    const a = document.createElement('a');
    a.href = img.url; a.download = img.name; a.click();
  };
  return (
    <>
      <button type="button" className="btn ghost" onClick={make}>📤 {t('sh.button')}</button>
      {img && createPortal(
        <div className="share-pop" role="dialog" aria-label={t('sh.button')}>
          <img src={img.url} alt={t('sh.alt')} />
          <div className="land-actions">
            <button type="button" className="btn primary" onClick={() => void share()}>📤 {t('sh.send')}</button>
            <a className="btn ghost wa-btn" href={`https://wa.me/?text=${encodeURIComponent(img.text)}`} target="_blank" rel="noreferrer">💬 {t('sh.whatsapp')}</a>
            <a className="btn ghost" href={img.url} download={img.name}>⬇ {t('sh.download')}</a>
            <button type="button" className="btn ghost" onClick={() => setImg(null)}>{t('ip.close')}</button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
