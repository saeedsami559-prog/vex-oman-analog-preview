import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { computeHand, floodMask } from '../../lib/flood';
import { emitVex } from '../../lib/vexBus';

export type FloodOverlay = { data: Uint8Array; n: number; color: [number, number, number]; alpha: number; url: string } | null;

function maskUrl(m: Uint8Array, n: number): string {
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  if (!g) return '';
  const img = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) if (m[i]) img.data.set([30, 110, 235, 90 + Math.round((m[i] / 255) * 150)], i * 4);
  g.putImageData(img, 0, 0);
  return c.toDataURL();
}

const MAX = 10;

/**
 * Simulate a flash flood: raise the water in the cell's wadis and watch which ground it reaches, on the map and
 * under the drone. HAND method on NASADEM; an illustration of exposure, not a forecast.
 */
export default function FloodSim({ heights, n, res, water, plotPx, onChange, autoPlay = false }: {
  heights: Float32Array; n: number; res: number; water: Uint8Array | null; plotPx: [number, number] | null; onChange: (o: FloodOverlay) => void; autoPlay?: boolean;
}) {
  const { t, num } = useI18n();
  const [on, setOn] = useState(autoPlay);
  const [level, setLevel] = useState(0);
  const [playing, setPlaying] = useState(autoPlay);
  const said = useRef(false);
  const hand = useMemo(() => (on ? computeHand(heights, n, { water }) : null), [on, heights, n, water]);
  const plotHand = useMemo(() => {
    if (!hand || !plotPx) return null;
    const [c, r] = plotPx.map(Math.round);
    if (c < 0 || r < 0 || c >= n || r >= n) return null;
    return hand.hand[r * n + c];
  }, [hand, plotPx, n]);
  const mask = useMemo(() => (hand ? floodMask(hand, level) : null), [hand, level]);

  useEffect(() => {
    if (!on || !mask || !level) { onChange(null); return; }
    onChange({ data: mask.data, n, color: [0.12, 0.45, 0.95], alpha: 0.75, url: maskUrl(mask.data, n) });
  }, [on, mask, level, n, onChange]);
  useEffect(() => () => onChange(null), [onChange]);

  // play: the water rises from the beds to MAX metres in about eight seconds
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => setLevel((l) => {
      const nx = Math.min(MAX, +(l + 0.25).toFixed(2));
      if (nx >= MAX) setPlaying(false);
      return nx;
    }), 200);
    return () => window.clearInterval(id);
  }, [playing]);
  // VEX warns once, when the water reaches the plot
  useEffect(() => {
    if (plotHand == null || said.current || !Number.isFinite(plotHand) || level < plotHand || level === 0) return;
    said.current = true;
    emitVex({ type: 'mood', mood: 'worried' });
    emitVex({ type: 'say', text: t('fl.vexWet', { lvl: num(Math.max(0.5, plotHand), 1) }) });
  }, [level, plotHand, t, num]);

  const reported = useRef(false);
  useEffect(() => { if (on && level >= 5 && !reported.current) { reported.current = true; emitVex({ type: 'progress', ev: { type: 'flood' } }); } }, [on, level]);
  const areaKm2 = mask ? (mask.areaPx * res * res) / 1e6 : 0;
  const wet = plotHand != null && Number.isFinite(plotHand) && level > 0 && level >= plotHand;
  return (
    <div className="flood-sim" data-vex="flood">
      <div className="flood-head">
        <button type="button" className={`btn small ${on ? 'primary' : 'ghost'}`} aria-pressed={on} onClick={() => { setOn(!on); setPlaying(false); setLevel(0); said.current = false; }}>🌊 {t('fl.toggle')}</button>
        {on && <button type="button" className="btn small ghost" onClick={() => { if (level >= MAX) setLevel(0); said.current = false; setPlaying((p) => !p); }}>{playing ? `⏸ ${t('fl.pause')}` : `▶ ${t('fl.play')}`}</button>}
      </div>
      {on && (
        <>
          <label className="flood-level small">
            {t('fl.level')}
            <input type="range" min={0} max={MAX} step={0.5} value={level} onChange={(e) => { setPlaying(false); setLevel(Number(e.target.value)); }} />
            <b>{num(level, 1)} {t('land.unit.m')}</b>
          </label>
          <p className={`small ${wet ? 'warn-text' : ''}`} role="status">
            {t('fl.area', { km2: num(areaKm2, 1) })}{' '}
            {plotHand != null && (Number.isFinite(plotHand)
              ? (wet ? <b>{t('fl.plotWet', { h: num(plotHand, 1) })}</b> : t('fl.plotDry', { h: num(plotHand, 1) }))
              : t('fl.plotNoBed'))}
          </p>
          <p className="small muted">{t('fl.note')}</p>
        </>
      )}
    </div>
  );
}
