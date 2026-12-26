import { useState } from 'react';
import { useI18n } from '../../i18n';
import { fetchServed, MANIFEST_URL, verify, type FileResult, type Manifest } from '../../lib/fingerprint';

/** Sources: recompute every data file's SHA-256 in this browser and compare it with data-manifest.json. */
export default function VerifyData() {
  const { t, num } = useI18n();
  const [grid, setGrid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);
  const [res, setRes] = useState<FileResult[] | null>(null);
  const [err, setErr] = useState(false);
  const run = async () => {
    setBusy(true); setRes(null); setErr(false); setDone(0);
    try {
      const m = (await (await fetch(MANIFEST_URL, { cache: 'no-store' })).json()) as Manifest;
      const list = m.files.filter((e) => grid || e.path.startsWith('data/'));
      setTotal(list.length);
      setRes(await verify(list, fetchServed, (_r, i) => setDone(i + 1)));
    } catch { setErr(true); }
    setBusy(false);
  };
  const bad = res?.filter((r) => !r.ok) ?? [];
  return (
    <section className="panel fp-box" id="verify" data-vex="verify">
      <h2>🔐 {t('fp.title')}</h2>
      <p className="small">{t('fp.lead')}</p>
      <label className="small fp-grid"><input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} disabled={busy} /> {t('fp.grid')}</label>
      <div className="fd-row">
        <button type="button" className="btn primary" onClick={() => void run()} disabled={busy}>{busy ? t('fp.busy', { i: num(done), n: num(total) }) : t('fp.button')}</button>
        <a className="btn small ghost" href={MANIFEST_URL} target="_blank" rel="noreferrer">data-manifest.json</a>
      </div>
      {err && <p className="small warn-text" role="alert">{t('fp.err')}</p>}
      {res && (
        <div role="status">
          <p className={bad.length ? 'warn-text' : 'fp-ok'}><b>{bad.length ? t('fp.bad', { n: num(bad.length), all: num(res.length) }) : t('fp.ok', { n: num(res.length) })}</b></p>
          {bad.length > 0 && <ul className="small">{bad.map((r) => <li key={r.path}><code>{r.path}</code> — {t(`fp.s_${r.status}`)}</li>)}</ul>}
        </div>
      )}
      <p className="small muted">{t('fp.honest')}</p>
      <p className="small muted">{t('fp.how')}</p>
    </section>
  );
}
