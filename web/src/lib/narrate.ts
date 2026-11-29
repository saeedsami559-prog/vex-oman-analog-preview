/**
 * VEX presents a report in short lines, each tied to the part of the page it is about. Built from the
 * report's own (already translated) sentences, so VEX says exactly what the report says: no AI involved.
 */
export interface Line { text: string; target?: string }

export interface CheckLine { key: string; level: 'ok' | 'warn' | 'bad'; label: string; text: string }

export function narrateLand(p: { verdict: string; where: string; scoreLine: string; checks: CheckLine[]; scan?: string | null; okIntro: string; outro: string }): Line[] {
  const lines: Line[] = [{ text: p.verdict, target: 'verdict' }];
  if (p.where) lines.push({ text: p.where, target: 'map' });
  lines.push({ text: p.scoreLine, target: 'score' });
  // problems first, worst first; then one line for everything that is fine
  const rank = { bad: 0, warn: 1, ok: 2 } as const;
  for (const c of [...p.checks].filter((c) => c.level !== 'ok').sort((a, b) => rank[a.level] - rank[b.level])) {
    lines.push({ text: `${c.label} ${c.text}`, target: `check-${c.key}` });
  }
  const ok = p.checks.filter((c) => c.level === 'ok');
  if (ok.length) lines.push({ text: `${p.okIntro} ${ok.map((c) => c.label.replace(/[:：]\s*$/, '')).join(', ')}.`, target: `check-${ok[0].key}` });
  if (p.scan) lines.push({ text: p.scan, target: 'drone' });
  lines.push({ text: p.outro });
  return lines;
}

/** How long a line stays up: long enough to read (about 14 characters a second), never under 3.5 s. */
export const lineMs = (text: string) => Math.max(3500, Math.min(11000, 1200 + text.length * 70));
