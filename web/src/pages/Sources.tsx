import { Link } from 'react-router-dom';
import { useI18n } from '../i18n';
import { scoresCsv } from '../lib/analysis';
import { useScoutGrid } from '../lib/scout';
import { gridGeoJson } from '../lib/openData';
import { useDataset } from '../lib/data';
import { DATA_SOURCES } from '../lib/sources';
import { ENV_URL } from '../lib/environment';
import ContinueExploring from '../components/common/ContinueExploring';
import PageToc from '../components/common/PageToc';
import VerifyData from '../components/common/VerifyData';

/** Data behind VEX Scout's drone, Check my land and Tower siting (not used in the similarity scores). */
const SCOUT_DATA = [
  { id: 'ghsl', name: 'JRC GHS-BUILT-H R2023A (ANBH, 2018)', licence: 'CC BY 4.0', url: 'https://human-settlement.emergency.copernicus.eu/ghs_buH2023.php' },
  { id: 'overture', name: 'Overture Maps buildings', licence: 'ODbL 1.0', url: 'https://overturemaps.org/' },
  { id: 'osm', name: 'OpenStreetMap', licence: 'ODbL 1.0', url: 'https://www.openstreetmap.org/copyright' },
  { id: 'worldcover', name: 'ESA WorldCover 10 m', licence: 'CC BY 4.0', url: 'https://esa-worldcover.org/' },
  { id: 'gsw', name: 'JRC Global Surface Water', licence: 'CC BY 4.0', url: 'https://global-surface-water.appspot.com/' },
  { id: 'modis', name: 'NASA MODIS MOD11A2 (land surface temperature)', licence: 'NASA open data', url: 'https://lpdaac.usgs.gov/products/mod11a2v061/' },
  { id: 'geonames', name: 'GeoNames', licence: 'CC BY 4.0', url: 'https://www.geonames.org/' },
  { id: 'esri', name: 'Esri World Imagery (Maxar, Earthstar Geographics)', licence: 'Esri terms; academic demonstration with attribution', url: 'https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9' },
];
import { BENCHMARKS, OMAN_CANDIDATES, ARTEMIS_SOURCES } from '../lib/atlas';
import { sourcesForSite } from '../lib/references';
import type { Provenance } from '../types';

interface UsedRow {
  siteId: string;
  features: string[];
  prov: Provenance;
}

export default function Sources() {
  const { t, loc, lang } = useI18n();
  const data = useDataset();
  const sites = [...data.earth_sites, ...data.targets];
  const name = (id: string) => loc(sites.find((s) => s.id === id)!.name);

  // One row per site x dataset (features sharing the same provenance are grouped).
  const used: UsedRow[] = [];
  for (const s of sites) {
    for (const [f, p] of Object.entries(s.provenance)) {
      const row = used.find((r) => r.siteId === s.id && r.prov.dataset === p.dataset && r.prov.products.join() === p.products.join());
      if (row) row.features.push(f);
      else used.push({ siteId: s.id, features: [f], prov: p });
    }
  }
  const missing = sites.flatMap((s) => s.missing.map((m) => ({ siteId: s.id, m })));
  const features = Object.values(data.config.criteria).flatMap((c) => c.features);
  const cellState = (siteId: string, f: string) => {
    const s = sites.find((x) => x.id === siteId)!;
    if (s.measured.includes(f)) return 'measured';
    return s.missing.find((m) => m.feature === f)?.status === 'not_applicable' ? 'na' : 'missing';
  };
  const MARK = { measured: '✓', missing: '–', na: '·' } as const;
  const LABEL = { measured: 'sources.matrixMeasured', missing: 'sources.matrixMissing', na: 'sources.matrixNa' } as const;

  return (
    <div className="page prose">
      <h1>{t('sources.title')}</h1>
      <p className="lead">{t('sources.intro')}</p>
      <PageToc />

      <section className="panel download-band">
        <div>
          <h2>{t('sources.downloadTitle')}</h2>
          <p className="muted">{t('sources.downloadText')}</p>
        </div>
        <div className="actions">
          <a className="btn primary" href={`${import.meta.env.BASE_URL}data/sites.json`} download="oman-analog-explorer-sites.json">
            {t('sources.downloadJson')}
          </a>
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              const blob = new Blob([scoresCsv(data, (s) => s.name.en)], { type: 'text/csv;charset=utf-8' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = 'oman-analog-explorer-scores.csv';
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
          >
            {t('sources.downloadCsv')}
          </button>
          <GeoButton />
        </div>
      </section>

      <VerifyData />

      <section className="panel context-source">
        <h2>
          {t('env.ctxTitle')} <span className="pill soft">{t('env.badge')}</span>
        </h2>
        <p>{t('env.ctxText')}</p>
        <p className="small">
          <a href="https://power.larc.nasa.gov/" target="_blank" rel="noreferrer">NASA POWER (power.larc.nasa.gov)</a> ·{' '}
          <a href={ENV_URL} download="oman-analog-explorer-environment.json">{t('env.download')}</a> ·{' '}
          <Link to="/atlas">{t('env.ctxAtlas')}</Link>
        </p>
      </section>

      <h2>{t('sources.matrixTitle')}</h2>
      <p className="muted">{t('sources.matrixIntro')}</p>
      <div className="table-wrap">
        <table className="table coverage-matrix">
          <thead>
            <tr>
              <th>{t('sources.colSite')}</th>
              {features.map((f) => (
                <th key={f} scope="col">{t(`features.${f}`)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sites.map((s) => (
              <tr key={s.id}>
                <th scope="row">
                  <span className={`dot ${s.body}`} /> <Link to={`/site/${s.id}`}>{loc(s.name)}</Link>
                </th>
                {features.map((f) => {
                  const st = cellState(s.id, f);
                  return (
                    <td key={f} className={`cov ${st}`} title={t(LABEL[st])}>
                      <span aria-hidden="true">{MARK[st]}</span>
                      <span className="sr-only">{t(LABEL[st])}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="cov-legend small muted">
        <span className="cov measured">✓</span> {t('sources.matrixMeasured')} · <span className="cov missing">–</span> {t('sources.matrixMissing')} · <span className="cov na">·</span> {t('sources.matrixNa')}
      </p>

      <h2>{t('sources.usedTitle')}</h2>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{t('sources.colSite')}</th>
              <th>{t('sources.colFeature')}</th>
              <th>{t('sources.colDataset')}</th>
              <th>{t('sources.colProducts')}</th>
              <th>{t('sources.colAcquired')}</th>
              <th>{t('sources.colRes')}</th>
            </tr>
          </thead>
          <tbody>
            {used.map((r) => (
              <tr key={`${r.siteId}-${r.prov.dataset}-${r.features[0]}`}>
                <td><Link to={`/site/${r.siteId}`}>{name(r.siteId)}</Link></td>
                <td>{r.features.map((f) => t(`features.${f}`)).join(', ')}</td>
                <td>{r.prov.dataset} <span className="muted small">({r.prov.version})</span></td>
                <td dir="ltr" className="small">
                  {r.prov.products.map((pid, i) =>
                    r.prov.urls.length === r.prov.products.length ? <a key={pid} href={r.prov.urls[i]} target="_blank" rel="noreferrer">{pid} </a> : <span key={pid}>{pid} </span>,
                  )}
                </td>
                <td dir="ltr" className="small">{r.prov.acquired.join(', ')}</td>
                <td className="nowrap">{r.prov.native_resolution_m} m</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>{t('sources.missingTitle')}</h2>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{t('sources.colSite')}</th>
              <th>{t('sources.colFeature')}</th>
              <th>{t('sources.colReason')}</th>
              <th>{t('sources.colNeeded')}</th>
            </tr>
          </thead>
          <tbody>
            {missing.map(({ siteId, m }) => (
              <tr key={`${siteId}-${m.feature}`}>
                <td><Link to={`/site/${siteId}`}>{name(siteId)}</Link></td>
                <td>{t(`features.${m.feature}`)}</td>
                <td>
                  <span className={`pill ${m.status === 'not_applicable' ? '' : 'warn'}`}>{t(`reason.${m.reason_code}`)}</span>{' '}
                  {lang === 'ar' ? m.reason_ar : m.reason_en}
                </td>
                <td className="small">{lang === 'ar' ? m.needed_ar : m.needed}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>{t('sources.candidatesTitle')}</h2>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{t('sources.colDataset')}</th>
              <th>{t('sources.colBody')}</th>
              <th>{t('sources.colUse')}</th>
              <th>{t('sources.colRes')}</th>
              <th>{t('sources.colProvider')}</th>
            </tr>
          </thead>
          <tbody>
            {DATA_SOURCES.map((d) => (
              <tr key={d.id}>
                <td><a href={d.url} target="_blank" rel="noreferrer">{d.name}</a></td>
                <td className="nowrap"><span className={`dot ${d.body}`} /> {t(`body.${d.body}`)}</td>
                <td>{loc(d.use)}</td>
                <td className="nowrap" dir="ltr">{d.resolution}</td>
                <td>{d.provider}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2>{t('sources.mapsTitle')}</h2>
      <p>{t('sources.mapsText')}</p>

      <h2>{t('sources.scoutTitle')}</h2>
      <p className="muted">{t('sources.scoutText')}</p>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>{t('sources.scoutData')}</th><th>{t('sources.scoutUse')}</th><th>{t('sources.scoutLicence')}</th></tr></thead>
          <tbody>
            {SCOUT_DATA.map((d) => (
              <tr key={d.id}>
                <td>{d.url ? <a href={d.url} target="_blank" rel="noreferrer">{d.name}</a> : d.name}</td>
                <td>{t(`sources.scout_${d.id}`)}</td>
                <td className="nowrap">{d.licence}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">{t('sources.ghslCite')}</p>

      <h2>{t('sources.siteTable')}</h2>
      <p className="muted">{t('sources.siteTableText')}</p>
      <div className="site-source-groups">
        {([
          ['explorer.groupOman', [...data.earth_sites, ...(data.benchmarks ?? []).filter((b) => b.role === 'candidate')]],
          ['explorer.groupTargets', data.targets],
          ['explorer.groupWorld', (data.benchmarks ?? []).filter((b) => b.role === 'benchmark')],
        ] as const).map(([key, list]) => (
          <div key={key} className="panel">
            <h3>{t(key)}</h3>
            <ul className="site-source-list">
              {list.map((site) => {
                const atlas = [...BENCHMARKS, ...OMAN_CANDIDATES].find((a) => a.id === site.id);
                const refs = sourcesForSite(site.id, atlas?.source ?? (site.id === 'moon_south_pole' ? ARTEMIS_SOURCES[0] : undefined));
                return (
                  <li key={site.id}>
                    <Link to={`/site/${site.id}`}><span className={`dot ${site.body}`} /> {loc(site.name)}</Link>
                    {refs.length ? (
                      <ul>
                        {refs.map((r) => (
                          <li key={r.url}><a href={r.url} target="_blank" rel="noreferrer">{r.label}</a></li>
                        ))}
                      </ul>
                    ) : (
                      <p className="muted small">{t('sources.dataOnly')}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      <ContinueExploring from="sources" />
    </div>
  );
}

/** The 449 VEX Scout cells as GeoJSON (open data, CC BY 4.0), for QGIS, Earth Engine or any web map. */
function GeoButton() {
  const { t } = useI18n();
  const { grid } = useScoutGrid();
  return (
    <button type="button" className="btn ghost" disabled={!grid} onClick={() => {
      if (!grid) return;
      const url = URL.createObjectURL(new Blob([JSON.stringify(gridGeoJson(grid))], { type: 'application/geo+json' }));
      const a = document.createElement('a'); a.href = url; a.download = 'oman-analog-explorer-cells.geojson'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }}>🗺️ {t('sources.downloadGeo')}</button>
  );
}
