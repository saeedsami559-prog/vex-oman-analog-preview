import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../../i18n';
import { compare, realRecords, type FieldRecord } from '../../lib/field';
import { openFieldDb } from '../../lib/fieldStore';
import { useCellLayers, useScoutGrid } from '../../lib/scout';

/** Trust: field checks recorded on this device. Demo records are never counted. */
export default function FieldChecks() {
  const { t, num } = useI18n();
  const { grid } = useScoutGrid();
  const layers = useCellLayers();
  const [rs, setRs] = useState<FieldRecord[] | null>(null);
  useEffect(() => { void openFieldDb().then(async (b) => setRs(b ? realRecords(await b.all()) : [])); }, []);
  const tally = { agrees: 0, differs: 0, cannot: 0 };
  for (const r of rs ?? []) {
    const cell = grid?.cells.find((c) => c.id === r.cellId) ?? null;
    for (const c of compare(r, cell, r.cellId ? layers?.cells[r.cellId]?.water_seasonal_pct ?? null : null)) tally[c.match]++;
  }
  return (
    <section className="panel" data-vex="field" id="field-checks">
      <h2>🥾 {t('fd.trustTitle')}</h2>
      <p>{rs == null ? '…' : rs.length === 0 ? t('fd.trustNone') : t('fd.trustSome', { n: num(rs.length), agree: num(tally.agrees), differ: num(tally.differs), cannot: num(tally.cannot) })}</p>
      <p className="small muted">{t('fd.trustNote')}</p>
      <Link to="/field" className="btn small">{t('fd.trustGo')}</Link>
    </section>
  );
}
