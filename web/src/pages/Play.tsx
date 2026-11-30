import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n';
import { imageOf, makeGame, type Body } from '../lib/analogGame';
import { emitVex, useVexPage } from '../lib/vexBus';

const ROUNDS = 10;
const BODIES: { id: Body; icon: string }[] = [{ id: 'earth', icon: '🌍' }, { id: 'mars', icon: '🔴' }, { id: 'moon', icon: '🌕' }];

/** "Earth, Mars or the Moon?": guess the world from a grey NASA image. Teaches what an analog site is. */
export default function Play() {
  const { t, lang, num } = useI18n();
  const [seed, setSeed] = useState(() => Date.now() % 100000);
  const game = useMemo(() => makeGame(ROUNDS, seed), [seed]);
  const [i, setI] = useState(0);
  const [pick, setPick] = useState<Body | null>(null);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [colour, setColour] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const done = i >= game.length;
  const p = game[Math.min(i, game.length - 1)];
  const img = imageOf(p);

  useVexPage({
    page: 'play',
    data: { game: 'Guess Earth, Mars or the Moon from grey NASA images', round: i + 1, of: ROUNDS, score },
    targets: ['game'],
    chips: [],
  });

  // preload the next picture so the game flows on a slow connection
  useEffect(() => { const n = game[i + 1]; if (n) { const im = new Image(); im.src = imageOf(n).url; } }, [game, i]);

  const answer = (b: Body) => {
    if (pick) return;
    setPick(b);
    setColour(false);
    const ok = b === p.body;
    if (ok) {
      setScore((s) => s + 1);
      setStreak((s) => s + 1);
      emitVex({ type: 'mood', mood: streak + 1 >= 3 ? 'excited' : 'happy', sparkle: streak + 1 >= 3 });
    } else {
      setStreak(0);
      emitVex({ type: 'mood', mood: 'unsure' });
      emitVex({ type: 'say', text: t('pg.vexWrong', { body: t(`pg.${p.body}`), place: lang === 'ar' ? p.ar : p.en }) });
    }
  };
  const next = () => {
    const last = i + 1 >= game.length;
    setI(i + 1); setPick(null); setColour(false); setLoaded(false);
    if (last) {
      const final = score;
      emitVex({ type: 'progress', ev: { type: 'game', score: final } });
      emitVex({ type: 'mood', mood: final >= 8 ? 'excited' : 'happy', sparkle: final >= 8 });
      emitVex({ type: 'say', text: t(final >= 8 ? 'pg.vexGreat' : final >= 5 ? 'pg.vexGood' : 'pg.vexTry', { n: num(final), of: num(ROUNDS) }) });
    }
  };
  const again = () => { setSeed((s) => s + 7919); setI(0); setScore(0); setStreak(0); setPick(null); setLoaded(false); };

  return (
    <div className="page play-page">
      <header className="lc-head">
        <p className="kicker">{t('pg.kicker')}</p>
        <h1>{t('pg.title')}</h1>
        <p className="lead">{t('pg.lead')}</p>
      </header>

      <section className="panel game-card" data-vex="game">
        {!done ? (
          <>
            <div className="game-top">
              <span>{t('pg.round', { n: num(i + 1), of: num(ROUNDS) })}</span>
              <span>⭐ {num(score)}</span>
              {streak >= 2 && <span className="game-streak">🔥 {t('pg.streak', { n: num(streak) })}</span>}
            </div>
            <figure className={`game-img ${pick ? (pick === p.body ? 'ok' : 'bad') : ''}`}>
              {!loaded && <span className="game-loading">{t('common.loading')}</span>}
              <img key={img.url} src={img.url} alt={t('pg.alt')} onLoad={() => setLoaded(true)} style={{ filter: colour ? 'none' : 'grayscale(1) contrast(1.25)' }} draggable={false} />
              {pick && <figcaption><b>{pick === p.body ? `✓ ${t('pg.right')}` : `✕ ${t('pg.wrong')}`}</b> {BODIES.find((x) => x.id === p.body)!.icon} {t(`pg.${p.body}`)}: {lang === 'ar' ? p.ar : p.en}</figcaption>}
            </figure>
            {!pick ? (
              <div className="game-choices" role="group" aria-label={t('pg.ask')}>
                {BODIES.map((b) => <button key={b.id} type="button" className="btn game-choice" disabled={!loaded} onClick={() => answer(b.id)}><span aria-hidden="true">{b.icon}</span>{t(`pg.${b.id}`)}</button>)}
              </div>
            ) : (
              <div className="land-actions">
                <button type="button" className="btn ghost" onClick={() => setColour((c) => !c)}>🎨 {colour ? t('pg.grey') : t('pg.colour')}</button>
                <button type="button" className="btn primary" onClick={next}>{i + 1 >= game.length ? t('pg.finish') : t('pg.next')} {lang === 'ar' ? '←' : '→'}</button>
              </div>
            )}
            <p className="small muted">{t('pg.credit')}: {img.credit}. {t('pg.hint')}</p>
          </>
        ) : (
          <div className="game-end">
            <p className="game-score">{num(score)} / {num(ROUNDS)}</p>
            <p>{t(score >= 8 ? 'pg.endGreat' : score >= 5 ? 'pg.endGood' : 'pg.endTry')}</p>
            <p className="small muted">{t('pg.lesson')}</p>
            <div className="land-actions">
              <button type="button" className="btn primary" onClick={again}>🔁 {t('pg.again')}</button>
              <Link className="btn ghost" to="/explorer">{t('pg.toExplorer')}</Link>
              <Link className="btn ghost" to="/scout">{t('pg.toScout')}</Link>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
