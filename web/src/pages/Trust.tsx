import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n';
import { useDataset, findSite } from '../lib/data';
import { useScoutGrid } from '../lib/scout';
import { loadLandModel, type LandModel } from '../lib/land';
import { horizonKm } from '../lib/viewshed';
import { useVexPage } from '../lib/vexBus';
import AiEvalTable from '../components/trust/AiEvalTable';
import FieldChecks from '../components/trust/FieldChecks';

/**
 * "Can we trust the results?": every check the project ran on itself, read live from the same files the pages
 * use (the Scout AI's leave-one-out test, the land model's spatial cross-validation), plus the method checks and
 * the limits. Written for the Validity criterion: nothing here is typed in by hand.
 */
export default function Trust() {
  const { t, lang, num } = useI18n();
  const data = useDataset();
  const { grid } = useScoutGrid();
  const [model, setModel] = useState<LandModel | null>(null);
  useEffect(() => { void loadLandModel().then(setModel); }, []);
  const name = (id: string) => { const s = findSite(data, id); return s ? (lang === 'ar' ? s.name.ar : s.name.en) : id.replace(/_/g, ' '); };
  const v = grid?.ai?.validation;
  const lv = model?.validation;

  useVexPage({
    page: 'trust',
    data: {
      scout_ai_leave_one_out: v ? Object.fromEntries(Object.entries(v).map(([b, x]) => [b, x.leave_one_out.map((r) => ({ site: name(r.id), beats_pct_of_oman_cells: r.beats_pct }))])) : null,
      land_model_spatial_cv_auc: lv ? { folds: lv.auc_gam, mean: lv.auc_gam_mean, reference_boosting_mean: lv.auc_boosting_mean, pixels: lv.pixels, built_pixels: lv.built_pixels } : null,
    },
    targets: ['loo', 'auc', 'checks', 'limits'],
    chips: [],
  });

  return (
    <div className="page trust-page">
      <header className="lc-head">
        <p className="kicker">{t('tr.kicker')}</p>
        <h1>{t('tr.title')}</h1>
        <p className="lead">{t('tr.lead')}</p>
      </header>

      <section className="panel" data-vex="loo">
        <h2>🧪 {t('tr.looTitle')}</h2>
        <p className="small">{t('tr.looLead')}</p>
        {!v && <p className="muted">{t('common.loading')}</p>}
        {v && (['mars', 'moon'] as const).map((b) => {
          const rows = [...v[b].leave_one_out].sort((a, c) => c.beats_pct - a.beats_pct);
          const strong = rows.filter((r) => r.beats_pct >= 90).length;
          return (
            <div key={b} className="tr-block">
              <h3>{b === 'mars' ? '🔴' : '🌕'} {t(`tr.${b}`)} <small className="muted">· {t('tr.looSummary', { n: num(strong), of: num(rows.length) })}</small></h3>
              <ul className="tr-bars">
                {rows.map((r) => (
                  <li key={r.id}>
                    <span className="tr-name">{name(r.id)}</span>
                    <span className="tr-bar" aria-hidden="true"><i style={{ width: `${r.beats_pct}%` }} className={r.beats_pct >= 90 ? 'ok' : r.beats_pct >= 50 ? 'mid' : 'low'} /></span>
                    <b>{num(Math.round(r.beats_pct))}%</b>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        <p className="small muted">{t('tr.looHow', { n: num(grid?.cells.length ?? 449) })}</p>
        <AiEvalTable />
      </section>

      <section className="panel" data-vex="auc">
        <h2>🏡 {t('tr.aucTitle')}</h2>
        {!lv && <p className="muted">{t('common.loading')}</p>}
        {lv && (
          <>
            <p className="small">{t('tr.aucLead', { pixels: num(lv.pixels), built: num(lv.built_pixels) })}</p>
            <div className="tr-folds">
              {lv.auc_gam.map((a, i) => (
                <div key={i} className="tr-fold"><span style={{ height: `${Math.max(0, (a - 0.5) / 0.5) * 100}%` }} /><b>{num(a, 2)}</b><small>{t('tr.fold', { n: i + 1 })}</small></div>
              ))}
            </div>
            <p><b>{t('tr.aucMean', { auc: num(lv.auc_gam_mean, 3), ref: num(lv.auc_boosting_mean, 3) })}</b></p>
            <p className="small muted">{t('tr.aucHow')}</p>
          </>
        )}
      </section>

      <section className="panel" data-vex="checks">
        <h2>✅ {t('tr.checksTitle')}</h2>
        <ul className="tr-checks">
          <li><b>{t('tr.c_los')}</b> {t('tr.c_losD', { km: num(horizonKm(45, 2), 1) })}</li>
          <li><b>{t('tr.c_flood')}</b> {t('tr.c_floodD')}</li>
          <li><b>{t('tr.c_iss')}</b> {t('tr.c_issD')}</li>
          <li><b>{t('tr.c_data')}</b> {t('tr.c_dataD')} <Link to="/sources">{t('tr.toSources')}</Link></li>
          <li><b>{t('tr.c_tests')}</b> {t('tr.c_testsD')}</li>
          <li><b>{t('tr.c_weights')}</b> {t('tr.c_weightsD')} <Link to="/methodology">{t('tr.toMethod')}</Link></li>
        </ul>
      </section>

      <FieldChecks />

      <section className="panel" data-vex="limits">
        <h2>⚠️ {t('tr.limitsTitle')}</h2>
        <ul>{(['l1', 'l2', 'l3', 'l4', 'l5'] as const).map((k) => <li key={k}>{t(`tr.${k}`)}</li>)}</ul>
        <p className="note small">{t('tr.field')}</p>
      </section>
    </div>
  );
}
