// "Ask VEX": the site's AI assistant, one endpoint for every page. Runs as a Vercel Function.
// The API key lives only in the Vercel environment variable ANTHROPIC_API_KEY; the browser never sees it.
// Request:  { question, lang, page, context, targets, history }
// Response: { answer, mood, point_to, model, ai: true }  (or { error } with a status code)

import { cleanRequest, parseReply, rateLimit, REPLY_TOOL, SYSTEM } from './_lib/vex.mjs';

const MODEL = process.env.VEX_ASSISTANT_MODEL || 'claude-haiku-5-5';
const TIMEOUT_MS = 20_000;
const hits = new Map(); // per-IP request times, this instance only (best effort)

const json = (status, body, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });

/** GET tells the page whether the assistant is switched on, without spending anything. */
export function GET() {
  return json(200, { enabled: !!process.env.ANTHROPIC_API_KEY, model: process.env.ANTHROPIC_API_KEY ? MODEL : null });
}

export async function POST(request) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return json(503, { error: 'not_configured' });

  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  const rl = rateLimit(hits, ip);
  if (!rl.ok) return json(429, { error: 'rate_limited', retry_after: rl.retryAfter }, { 'retry-after': String(rl.retryAfter) });

  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'bad_json' });
  }
  const req = cleanRequest(body);
  if (req.error) return json(400, { error: req.error });

  const messages = [
    ...req.history,
    {
      role: 'user',
      content: `lang: ${req.lang}\npage: ${req.page}\ntargets: ${JSON.stringify(req.targets)}\n<page_context>\n${req.context}\n</page_context>\n<user_question>\n${req.question}\n</user_question>`,
    },
  ];

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 500,
        system: SYSTEM,
        tools: [REPLY_TOOL],
        tool_choice: { type: 'tool', name: 'reply' },
        messages,
      }),
    });
    const out = await r.json().catch(() => null);
    if (!r.ok) return json(502, { error: 'upstream', status: r.status });
    const tool = (out?.content || []).find((c) => c.type === 'tool_use' && c.name === 'reply');
    const text = (out?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    const reply = parseReply(tool ? tool.input : text, req.targets);
    if (!reply) return json(502, { error: 'bad_reply' });
    return json(200, { ...reply, model: MODEL, ai: true });
  } catch (e) {
    return json(e?.name === 'AbortError' ? 504 : 502, { error: e?.name === 'AbortError' ? 'timeout' : 'network' });
  } finally {
    clearTimeout(timer);
  }
}
