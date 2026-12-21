// Brushline photo analysis server (runs on Cloudflare Workers).
// The app sends one downscaled JPEG; the server asks Claude's vision model for a JSON report
// in a fixed format (structured outputs), checks the answer, and returns it. Photos are not stored here.
import { countCheck, getUsage, userOf, type UsageEnv } from './usage.ts';
import { ANALYSIS_PROMPT, DETAIL_JSON_SCHEMA, DETAIL_PROMPT, MARKS_JSON_SCHEMA, MARKS_PROMPT, RESULT_JSON_SCHEMA, validateDetail, validateMarks, validateResult } from '../../src/engine/trailcam.ts';

export interface Env extends UsageEnv {
  ANTHROPIC_API_KEY: string;
  /** Shared key the app sends in x-fieldcheck-key. Keeps casual abuse out; not a strong secret. */
  APP_KEY: string;
  /** Claude model id for the whole-photo look. */
  MODEL?: string;
  /** Model for the antler close-up; defaults to MODEL. A stronger model here helps point counts most. */
  MODEL_DETAIL?: string;
}

const MAX_IMAGE_BYTES = 4_500_000; // Claude's per-image limit is about 5 MB

/** Model text -> JSON object, salvaging fenced or prose-wrapped JSON. Null if unusable. */
export function parseModelJson(text: string): unknown {
  const candidates = [text, text.replace(/```(?:json)?/gi, ''), text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)];
  for (const c of candidates) {
    if (!c || !c.includes('{')) continue;
    try {
      const v: unknown = JSON.parse(c);
      if (v && typeof v === 'object') return v;
    } catch { /* try the next salvage */ }
  }
  return null;
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export async function handle(req: Request, env: Env, fetchImpl: typeof fetch = fetch): Promise<Response> {
  const url = new URL(req.url);
  if (req.method === 'GET' && url.pathname === '/v1/health') return json({ ok: true });
  const authed = !!env.APP_KEY && req.headers.get('x-fieldcheck-key') === env.APP_KEY;
  if (req.method === 'GET' && url.pathname === '/v1/usage') {
    if (!authed) return json({ error: 'unauthorized' }, 401);
    return json(await getUsage(env, userOf(req), fetchImpl));
  }
  if (req.method !== 'POST' || url.pathname !== '/v1/analyze') return json({ error: 'not found' }, 404);
  if (!authed) return json({ error: 'unauthorized' }, 401);
  const user = userOf(req);

  let body: { image?: unknown; mediaType?: unknown; mode?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const image = typeof body.image === 'string' ? body.image : '';
  const mediaType = body.mediaType === 'image/png' ? 'image/png' : 'image/jpeg';
  if (!image || !/^[A-Za-z0-9+/=]+$/.test(image.slice(0, 200))) return json({ error: 'image must be base64' }, 400);
  if ((image.length * 3) / 4 > MAX_IMAGE_BYTES) return json({ error: 'image too large; send it under 4.5 MB' }, 413);

  const mode = body.mode === 'detail' || body.mode === 'marks' ? body.mode : 'overview';
  const detail = mode === 'detail';
  const MODES = {
    overview: { prompt: ANALYSIS_PROMPT, schema: RESULT_JSON_SCHEMA, ask: 'Fill in the report for this photo.' },
    detail: { prompt: DETAIL_PROMPT, schema: DETAIL_JSON_SCHEMA, ask: 'Count the points on each antler of this buck.' },
    marks: { prompt: MARKS_PROMPT, schema: MARKS_JSON_SCHEMA, ask: 'Place the four spread marks and count the points.' },
  } as const;
  const m = MODES[mode];

  // Each whole-photo look counts as one check against the monthly allowance.
  if (mode === 'overview') {
    const u = await getUsage(env, user, fetchImpl);
    if (u.used >= u.limit) {
      return json({ error: 'limit_reached', message: u.plan === 'pro' ? `All ${u.limit} photo checks for this month are used.` : `All ${u.limit} free photo checks for this month are used. Brushline Pro includes more.`, ...u }, 402);
    }
  }
  const apiReq = {
    model: (mode !== 'overview' && env.MODEL_DETAIL) || env.MODEL || 'claude-sonnet-5-5',
    // Headroom: on models that think before answering, a tight cap truncates the
    // JSON mid-object and the whole reply comes back unreadable.
    max_tokens: 4096,
    system: m.prompt,
    // Structured outputs: the reply is JSON matching the schema, on every current model.
    output_config: { format: { type: 'json_schema', schema: m.schema } },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
        { type: 'text', text: m.ask },
      ],
    }],
  };

  const started = Date.now();
  // One retry when the model answers 200 but the text is not usable JSON
  // (truncated, empty, or prose) — that failure is usually transient.
  let out: { content?: { type: string; text?: string }[]; model?: string; stop_reason?: string } = {};
  let parsed: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    let r: Response;
    try {
      r = await fetchImpl('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify(apiReq),
      });
    } catch {
      return json({ error: 'analysis service unreachable' }, 502);
    }
    if (!r.ok) {
      // Pass Anthropic's own explanation through (e.g. "Your credit balance is too low"):
      // it names the fix and holds nothing secret. Also log it for `npx wrangler tail`.
      let reason = '';
      try { reason = String(((await r.json()) as { error?: { message?: string } }).error?.message ?? '').slice(0, 200); } catch { /* no body */ }
      console.log(`Anthropic API ${r.status}: ${reason}`);
      const status = r.status === 429 || r.status === 529 ? 503 : 502;
      return json({ error: `analysis service error ${r.status}${reason ? `: ${reason}` : ''}` }, status);
    }
    out = (await r.json()) as typeof out;
    const text = (out.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('');
    parsed = parseModelJson(text);
    if (parsed) break;
    console.log(`unreadable ${mode} reply (attempt ${attempt + 1}): stop_reason=${out.stop_reason ?? '?'} blocks=${(out.content ?? []).map((c) => c.type).join(',') || 'none'} text=${text.length} chars`);
  }
  const ms = Date.now() - started;
  console.log(`${mode === 'overview' ? 'overview' : mode === 'detail' ? 'close-up' : 'spread marks'} in ${(ms / 1000).toFixed(1)}s with ${out.model ?? apiReq.model}, image ${Math.round((image.length * 3) / 4 / 1024)} KB`);
  if (mode === 'marks') {
    const marks = validateMarks(parsed);
    if (!marks) return json({ error: 'analysis came back unreadable' }, 502);
    return json({ marks, model: out.model ?? apiReq.model, ms });
  }
  if (detail) {
    const d = validateDetail(parsed);
    if (!d) return json({ error: 'analysis came back unreadable' }, 502);
    return json({ detail: d, model: out.model ?? apiReq.model, ms });
  }
  const result = validateResult(parsed);
  if (!result) return json({ error: 'analysis came back unreadable' }, 502);
  await countCheck(env, user);
  return json({ result, model: out.model ?? apiReq.model, ms });
}
