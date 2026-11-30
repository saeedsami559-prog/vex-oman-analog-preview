import { useEffect, useRef } from 'react';
import { skyAt } from '../../lib/skyHour';

/**
 * A cheap 2D overlay over the drone's WebGL view: drifting dust in the hot hours, stars and a few fireflies
 * at night, and a burst of four-point sparkles when `celebrate` changes (an excellent land verdict).
 * At most ~70 particles; stops when the tab is hidden; off under prefers-reduced-motion.
 */
interface P { x: number; y: number; vx: number; vy: number; r: number; a: number; kind: 'dust' | 'star' | 'fly' | 'spark'; life: number }

export default function SkyFx({ hour, celebrate }: { hour: number; celebrate?: string | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const hourRef = useRef(hour);
  const parts = useRef<P[]>([]);
  hourRef.current = hour;

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    let reduced = false;
    try { reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { /* ignore */ }
    if (reduced) return;
    const g = c.getContext('2d');
    if (!g) return;
    let raf = 0, last = performance.now();
    const size = () => {
      const r = c.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.max(1, Math.round(r.width * dpr));
      c.height = Math.max(1, Math.round(r.height * dpr));
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(c);
    const W = () => c.clientWidth, H = () => c.clientHeight;
    const spawn = (kind: P['kind']): P => {
      const w = W(), h = H();
      if (kind === 'star') return { kind, x: Math.random() * w, y: Math.random() * h * 0.42, vx: 0, vy: 0, r: Math.random() * 1.2 + 0.4, a: Math.random(), life: Infinity };
      if (kind === 'fly') return { kind, x: Math.random() * w, y: h * (0.55 + Math.random() * 0.4), vx: (Math.random() - 0.5) * 14, vy: (Math.random() - 0.5) * 10, r: 1.8, a: Math.random() * 6, life: Infinity };
      return { kind, x: Math.random() * w, y: h * (0.35 + Math.random() * 0.65), vx: 14 + Math.random() * 26, vy: (Math.random() - 0.5) * 6, r: Math.random() * 1.6 + 0.6, a: 0.15 + Math.random() * 0.3, life: Infinity };
    };
    const star4 = (x: number, y: number, s: number) => {
      g.beginPath();
      g.moveTo(x, y - s); g.lineTo(x + s * 0.25, y - s * 0.25); g.lineTo(x + s, y); g.lineTo(x + s * 0.25, y + s * 0.25);
      g.lineTo(x, y + s); g.lineTo(x - s * 0.25, y + s * 0.25); g.lineTo(x - s, y); g.lineTo(x - s * 0.25, y - s * 0.25);
      g.closePath(); g.fill();
    };
    let onScreen = true;
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver((e) => { onScreen = e.some((x) => x.isIntersecting); }) : null;
    io?.observe(c);
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (!onScreen || document.hidden) { last = now; return; }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (document.hidden) return;
      const h = hourRef.current, sky = skyAt(h);
      const hot = h >= 11 && h <= 16.5;
      const want = { star: Math.round(sky.night * 45), fly: sky.night > 0.6 ? 8 : 0, dust: hot ? 26 : 0 };
      const ps = parts.current;
      for (const k of ['star', 'fly', 'dust'] as const) {
        const have = ps.filter((p) => p.kind === k).length;
        if (have < want[k]) ps.push(spawn(k));
        else if (have > want[k]) { const i = ps.findIndex((p) => p.kind === k); if (i >= 0) ps.splice(i, 1); }
      }
      g.clearRect(0, 0, W(), H());
      for (let i = ps.length - 1; i >= 0; i--) {
        const p = ps[i];
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.kind === 'dust') {
          if (p.x > W() + 4) { p.x = -4; p.y = H() * (0.35 + Math.random() * 0.65); }
          g.fillStyle = `rgba(236,214,170,${p.a})`;
          g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.283); g.fill();
        } else if (p.kind === 'star') {
          p.a += dt * 0.8;
          g.fillStyle = `rgba(255,255,255,${(0.45 + 0.45 * Math.sin(p.a * 3)) * sky.night})`;
          g.fillRect(p.x, p.y, p.r, p.r);
        } else if (p.kind === 'fly') {
          p.a += dt;
          p.vx += (Math.random() - 0.5) * 20 * dt; p.vy += (Math.random() - 0.5) * 20 * dt;
          if (p.x < 0 || p.x > W()) p.vx *= -1;
          if (p.y < H() * 0.5 || p.y > H()) p.vy *= -1;
          const glow = 0.35 + 0.65 * Math.max(0, Math.sin(p.a * 2.2));
          g.fillStyle = `rgba(214,255,120,${glow})`;
          g.shadowColor = 'rgba(214,255,120,0.9)'; g.shadowBlur = 8;
          g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.283); g.fill();
          g.shadowBlur = 0;
        } else {
          p.life -= dt; p.vy += 30 * dt;
          if (p.life <= 0) { ps.splice(i, 1); continue; }
          g.fillStyle = `rgba(255,226,120,${Math.min(1, p.life * 1.5)})`;
          star4(p.x, p.y, p.r * (0.6 + 0.4 * Math.sin(p.life * 12)));
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io?.disconnect(); };
  }, []);

  // sparkle burst
  useEffect(() => {
    if (!celebrate || !ref.current) return;
    const w = ref.current.clientWidth, h = ref.current.clientHeight;
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 140;
      parts.current.push({ kind: 'spark', x: w / 2, y: h * 0.45, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, r: 5 + Math.random() * 6, a: 1, life: 1 + Math.random() * 0.8 });
    }
  }, [celebrate]);

  return <canvas ref={ref} className="drone-fx" aria-hidden="true" />;
}
