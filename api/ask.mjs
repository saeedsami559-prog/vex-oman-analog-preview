// VEX Land assistant: answers questions about one plot report, in the user's language, using Claude.
// Runs as a Vercel Function. The API key lives only in the Vercel environment variable ANTHROPIC_API_KEY;
// the browser never sees it. The model is told to answer only from the report it is given.

const MODEL = process.env.VEX_ASSISTANT_MODEL || 'claude-haiku-5-5';
const MAX_REPORT = 12000; // characters of report JSON accepted
const MAX_Q = 600; // characters of question accepted

const SYSTEM = `You are the VEX Land assistant on a free website that screens plots of land in Oman from open data.
You receive a JSON report about ONE plot and a question from a landowner. Rules:
- Answer only from the report. If the report does not contain the answer, say you do not know and what would be needed (for example a site visit, a soil test or the municipality).
- Never invent numbers, place names, prices, laws or permits. Quote the report's numbers with their units.
- The report has two parts: "model" (an AI model of where people in Oman have built, a percentile, with feature contributions) and "checks" (transparent rules for flood, slope, road access and heat). When they disagree, say so; safety checks come first.
- This is a desk screening, not an engineering, soil or legal opinion. Say so briefly when the question is about building, safety or buying.
- Answer in the language of the question (Arabic or English). Keep it short: at most 6 sentences or 5 bullets.`;

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

export async function POST(request) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return json(503, { error: 'not_configured' });
  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'bad_json' });
  }
  const question = typeof body?.question === 'string' ? body.question.trim().slice(0, MAX_Q) : '';
  const report = JSON.stringify(body?.report ?? null).slice(0, MAX_REPORT);
  const history = Array.isArray(body?.history) ? body.history.slice(-6) : [];
  if (!question || report === 'null') return json(400, { error: 'missing' });

  const messages = [];
  for (const h of history) {
    if ((h?.role === 'user' || h?.role === 'assistant') && typeof h.text === 'string') messages.push({ role: h.role, content: h.text.slice(0, 1500) });
  }
  while (messages.length && messages[0].role !== 'user') messages.shift();
  messages.push({ role: 'user', content: `<report>\n${report}\n</report>\n\nQuestion: ${question}` });

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODEL, max_tokens: 500, system: SYSTEM, messages }),
    });
    const out = await r.json();
    if (!r.ok) return json(502, { error: 'upstream', status: r.status, detail: out?.error?.type ?? null });
    const text = (out.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
    return json(200, { answer: text, model: MODEL });
  } catch {
    return json(502, { error: 'network' });
  }
}
