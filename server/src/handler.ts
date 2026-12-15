// FieldCheck photo analysis server (runs on Cloudflare Workers).
// The app sends one downscaled JPEG; the server asks Claude's vision model for a JSON report
// in a fixed format (structured outputs), checks the answer, and returns it. Photos are not stored here.
import { ANALYSIS_PROMPT, RESULT_JSON_SCHEMA, validateResult } from '../../src/engine/trailcam.ts';

export interface Env {
  ANTHROPIC_API_KEY: string;
  /** Shared key the app sends in x-fieldcheck-key. Keeps casual abuse out; not a strong secret. */
  APP_KEY: string;
  /** Claude model id. Default favours accuracy; a cheaper model can be set in wrangler.toml. */
  MODEL?: string;
}

const MAX_IMAGE_BYTES = 4_500_000; // Claude's per-image limit is about 5 MB
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export async function handle(req: Request, env: Env, fetchImpl: typeof fetch = fetch): Promise<Response> {
  const url = new URL(req.url);
  if (req.method === 'GET' && url.pathname === '/v1/health') return json({ ok: true });
  if (req.method !== 'POST' || url.pathname !== '/v1/analyze') return json({ error: 'not found' }, 404);
  if (!env.APP_KEY || req.headers.get('x-fieldcheck-key') !== env.APP_KEY) return json({ error: 'unauthorized' }, 401);

  let body: { image?: unknown; mediaType?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const image = typeof body.image === 'string' ? body.image : '';
  const mediaType = body.mediaType === 'image/png' ? 'image/png' : 'image/jpeg';
  if (!image || !/^[A-Za-z0-9+/=]+$/.test(image.slice(0, 200))) return json({ error: 'image must be base64' }, 400);
  if ((image.length * 3) / 4 > MAX_IMAGE_BYTES) return json({ error: 'image too large; send it under 4.5 MB' }, 413);

  const apiReq = {
    model: env.MODEL || 'claude-sonnet-5-5',
    max_tokens: 1024,
    system: ANALYSIS_PROMPT,
    // Structured outputs: the reply is JSON matching the schema, on every current model.
    output_config: { format: { type: 'json_schema', schema: RESULT_JSON_SCHEMA } },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
        { type: 'text', text: 'Fill in the report for this photo.' },
      ],
    }],
  };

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
  const out = (await r.json()) as { content?: { type: string; text?: string }[]; model?: string };
  const text = out.content?.find((c) => c.type === 'text')?.text ?? '';
  let parsed: unknown = null;
  try { parsed = JSON.parse(text); } catch { /* handled below */ }
  const result = validateResult(parsed);
  if (!result) return json({ error: 'analysis came back unreadable' }, 502);
  return json({ result, model: out.model ?? apiReq.model });
}
