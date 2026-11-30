/**
 * Calendar files (.ics, RFC 5545) made in the browser, as in the Mansoorah booking flow: a space-station pass or
 * a field-visit window goes straight into the phone's calendar, with a reminder. Tested in ics.test.ts.
 */
const pad = (n: number) => String(n).padStart(2, '0');
const stamp = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
const day = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
/** Escape text and fold lines at 75 octets-ish (73 characters here, safe for Arabic too). */
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = (line: string) => {
  const out: string[] = [];
  for (let i = 0; i < line.length; i += 60) out.push((i ? ' ' : '') + line.slice(i, i + 60));
  return out.join('\r\n');
};

export interface CalEvent { uid: string; title: string; description: string; location?: string; start: Date; end: Date; allDay?: boolean; alarmMin?: number }

export function icsFile(events: CalEvent[], now = new Date()): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Team VEX//Oman Analog Explorer//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}@vex-oman-analog`, `DTSTAMP:${stamp(now)}`);
    if (e.allDay) lines.push(`DTSTART;VALUE=DATE:${day(e.start)}`, `DTEND;VALUE=DATE:${day(e.end)}`);
    else lines.push(`DTSTART:${stamp(e.start)}`, `DTEND:${stamp(e.end)}`);
    lines.push(fold(`SUMMARY:${esc(e.title)}`), fold(`DESCRIPTION:${esc(e.description)}`));
    if (e.location) lines.push(fold(`LOCATION:${esc(e.location)}`));
    if (e.alarmMin) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', fold(`DESCRIPTION:${esc(e.title)}`), `TRIGGER:-PT${e.alarmMin}M`, 'END:VALARM');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

/** Save an .ics file (the phone offers to add it to the calendar). */
export function downloadIcs(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** The next start of a field visit in month `m0` (0-11), on day `day`: this year if still ahead, else next year. */
export function nextVisit(now: Date, m0: number, day = 10): Date {
  let y = now.getUTCFullYear();
  if (Date.UTC(y, m0, day) <= now.getTime()) y += 1;
  return new Date(Date.UTC(y, m0, day));
}
