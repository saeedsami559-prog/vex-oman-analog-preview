// "Ask VEX": the site's AI assistant, one endpoint for every page. Runs as a Vercel Function.
// Provider, as in Team VEX's Smart Plant Pot: Google Gemini when GEMINI_API_KEY is set (free tier available),
// otherwise Claude when ANTHROPIC_API_KEY is set; AI_PROVIDER forces one, AI_MODEL overrides the model.
// Keys live only in Vercel's environment variables; the browser never sees them.
// Request:  { question, lang, page, context, targets, history }
// Response: { answer, mood, point_to, provider, model, ai: true }  (or { error } with a status code)

import { cleanRequest, geminiBody, geminiText, parseReply, providerConfig, rateLimit, REPLY_TOOL, SYSTEM } from './_lib/vex.mjs';

const TIMEOUT_MS = 20_000;
const hits = new Map(); // per-IP request times, this instance only (best effort)

const json = (status, body, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });

/** GET tells the page whether the assistant is on and which AI it uses, without spending anything. */
export function GET() {
  const cfg = providerConfig(process.env);
  return json(200, { enabled: cfg.provider !== 'off', provider: cfg.provider === 'off' ? null : cfg.provider, model: cfg.model });
}

async function askGemini(cfg, messages, signal) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`;
  const r = await fetch(url, { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.key }, body: JSON.stringify(geminiBody(SYSTEM, messages)) });
  const out = await r.json().catch(() => null);
  if (!r.ok) return { error: r.status === 429 ? 'busy' : 'upstream', status: r.status };
  const text = geminiText(out);
  return text ? { raw: text } : { error: 'bad_reply' };
}

async function askClaude(cfg, messages, signal) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json', 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: cfg.model, max_tokens: 500, system: SYSTEM, tools: [REPLY_TOOL], tool_choice: { type: 'tool', name: 'reply' }, messages }),
  });
  const out = await r.json().catch(() => null);
  if (!r.ok) return { error: r.status === 429 ? 'busy' : 'upstream', status: r.status };
  const tool = (out?.content || []).find((c) => c.type === 'tool_use' && c.name === 'reply');
  const text = (out?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  return { raw: tool ? tool.input : text };
}

export async function POST(request) {
  const cfg = providerConfig(process.env);
  if (cfg.provider === 'off') return json(503, { error: 'not_configured' });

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
    const res = cfg.provider === 'gemini' ? await askGemini(cfg, messages, ctrl.signal) : await askClaude(cfg, messages, ctrl.signal);
    if (res.error) return json(res.error === 'busy' ? 429 : 502, { error: res.error === 'busy' ? 'rate_limited' : res.error, status: res.status ?? null });
    const reply = parseReply(res.raw, req.targets);
    if (!reply) return json(502, { error: 'bad_reply' });
    return json(200, { ...reply, provider: cfg.provider, model: cfg.model, ai: true });
  } catch (e) {
    return json(e?.name === 'AbortError' ? 504 : 502, { error: e?.name === 'AbortError' ? 'timeout' : 'network' });
  } finally {
    clearTimeout(timer);
  }
}
