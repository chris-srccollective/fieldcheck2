/// <reference types="node" />
// Server tests with the Claude API mocked out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../server/src/handler.ts';

const env = { ANTHROPIC_API_KEY: 'sk-test', APP_KEY: 'app-key' };
const img = Buffer.from('fake-jpeg-bytes').toString('base64');
const post = (body: unknown, key = 'app-key') =>
  new Request('https://x/v1/analyze', { method: 'POST', headers: { 'x-fieldcheck-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) });

const claudeReply = (input: unknown) => async (_url: string | URL | Request, init?: RequestInit) => {
  const sent = JSON.parse(String(init!.body));
  assert.equal(sent.output_config.format.type, 'json_schema');
  assert.equal(sent.tool_choice, undefined);
  assert.equal(sent.messages[0].content[0].source.data, img);
  assert.equal((init!.headers as Record<string, string>)['x-api-key'], 'sk-test');
  const text = typeof input === 'string' ? input : JSON.stringify(input);
  return new Response(JSON.stringify({ model: 'claude-test', content: [{ type: 'text', text }] }), { status: 200 });
};

test('health and routing', async () => {
  assert.equal((await handle(new Request('https://x/v1/health'), env)).status, 200);
  assert.equal((await handle(new Request('https://x/nope'), env)).status, 404);
});

test('rejects a missing or wrong app key', async () => {
  assert.equal((await handle(post({ image: img }, 'wrong'), env)).status, 401);
});

test('rejects bad images', async () => {
  assert.equal((await handle(post({ image: '<script>' }), env)).status, 400);
  assert.equal((await handle(post({ image: 'A'.repeat(7_000_000) }), env)).status, 413);
});

test('returns a validated result', async () => {
  const input = { imageQuality: 'good', empty: false, notes: 'ok', animals: [{ species: 'white-tailed deer', count: 2, deer: { deerClass: 'buck', antlers: 'hard', pointsLeft: 5, pointsRight: 4, unbranchedAntler: 'no', spreadVsEars: 'wider', headOn: true, earsAlert: true } }] };
  const res = await handle(post({ image: img }), env, claudeReply(input) as typeof fetch);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.result.animals[0].deer.pointsLeft, 5);
  assert.equal(body.model, 'claude-test');
});

test('unreadable model output and upstream errors', async () => {
  assert.equal((await handle(post({ image: img }), env, claudeReply('garbage') as typeof fetch)).status, 502);
  const busy = async () => new Response('{}', { status: 529 });
  assert.equal((await handle(post({ image: img }), env, busy as typeof fetch)).status, 503);
});

test('salvages fenced JSON and retries an unreadable reply once', async () => {
  const good = { imageQuality: 'good', empty: true, animals: [], notes: '' };
  const fenced = await handle(post({ image: img }), env, claudeReply('```json\n' + JSON.stringify(good) + '\n```') as typeof fetch);
  assert.equal(fenced.status, 200);
  let calls = 0;
  const flaky = async () => {
    calls++;
    const text = calls === 1 ? '{"imageQuality":"good","anim' : JSON.stringify(good);
    return new Response(JSON.stringify({ model: 'm', stop_reason: calls === 1 ? 'max_tokens' : 'end_turn', content: [{ type: 'text', text }] }));
  };
  const retried = await handle(post({ image: img }), env, flaky as typeof fetch);
  assert.equal(retried.status, 200);
  assert.equal(calls, 2);
});

test("passes Anthropic's reason through", async () => {
  const lowCredit = async () => new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }), { status: 400 });
  const res = await handle(post({ image: img }), env, lowCredit as typeof fetch);
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /400: Your credit balance is too low/);
});

test('close-up mode uses the detail schema and model', async () => {
  let sent: any;
  const fake = async (_u: string | URL | Request, init?: RequestInit) => {
    sent = JSON.parse(String(init!.body));
    return new Response(JSON.stringify({ model: 'big', content: [{ type: 'text', text: JSON.stringify({ found: true, imageQuality: 'good', deer: { deerClass: 'buck', antlers: 'hard', pointsLeft: 5, pointsRight: 5, pointsConfidence: 'counted', unbranchedAntler: 'no', spreadVsEars: 'unclear', headOn: true, earsAlert: true } }) }] }), { status: 200 });
  };
  const res = await handle(post({ image: img, mode: 'detail' }), { ...env, MODEL_DETAIL: 'claude-opus-test' }, fake as typeof fetch);
  assert.equal(res.status, 200);
  assert.equal(sent.model, 'claude-opus-test');
  assert.ok(sent.output_config.format.schema.properties.found);
  const body = await res.json();
  assert.equal(body.detail.deer.pointsLeft, 5);
});

test('marks mode returns validated dots', async () => {
  const fake = async () => new Response(JSON.stringify({ model: 'm', content: [{ type: 'text', text: JSON.stringify({ found: true, headOn: true, earsAlert: true, earTipLeft: { x: 0.3, y: 0.5, visible: true }, earTipRight: { x: 0.7, y: 0.5, visible: true }, antlerLeft: { x: 0.25, y: 0.2, visible: true }, antlerRight: { x: 0.75, y: 0.2, visible: true }, pointsLeft: 4, pointsRight: 4, pointsConfidence: 'counted' }) }] }));
  const res = await handle(post({ image: img, mode: 'marks' }), env, fake as typeof fetch);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).marks.antlerRight.x, 0.75);
});

// ---------------- usage allowance ----------------
const memKV = () => {
  const m = new Map<string, string>();
  return { m, get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => { m.set(k, v); } };
};
const okReply = async () => new Response(JSON.stringify({ model: 'm', content: [{ type: 'text', text: JSON.stringify({ imageQuality: 'good', empty: true, animals: [], notes: '' }) }] }));
const postAs = (user: string | null, body: unknown = { image: img }) =>
  new Request('https://x/v1/analyze', { method: 'POST', headers: { 'x-fieldcheck-key': 'app-key', ...(user ? { 'x-fieldcheck-user': user } : {}) }, body: JSON.stringify(body) });

test('free allowance counts overviews only and stops at the limit', async () => {
  const kv = memKV();
  const e = { ...env, USAGE: kv, FREE_LIMIT: '2' };
  const user = 'phone-abc12345';
  assert.equal((await handle(postAs(user), e, okReply as typeof fetch)).status, 200);
  assert.equal((await handle(postAs(user, { image: img, mode: 'detail' }), e, okReply as typeof fetch)).status, 200); // close-ups are not counted
  assert.equal((await handle(postAs(user), e, okReply as typeof fetch)).status, 200);
  const third = await handle(postAs(user), e, okReply as typeof fetch);
  assert.equal(third.status, 402);
  const body = await third.json();
  assert.equal(body.error, 'limit_reached');
  assert.equal(body.used, 2);
  const usage = await (await handle(new Request('https://x/v1/usage', { headers: { 'x-fieldcheck-key': 'app-key', 'x-fieldcheck-user': user } }), e)).json();
  assert.deepEqual([usage.used, usage.limit, usage.plan], [2, 2, 'free']);
});

test('old builds without a user id share the legacy allowance', async () => {
  const kv = memKV();
  const e = { ...env, USAGE: kv, LEGACY_LIMIT: '1' };
  assert.equal((await handle(postAs(null), e, okReply as typeof fetch)).status, 200);
  assert.equal((await handle(postAs(null), e, okReply as typeof fetch)).status, 402);
});

test('Pro from RevenueCat gets the Pro limit, cached for an hour', async () => {
  const kv = memKV();
  let rcCalls = 0;
  const fake = async (u: string | URL | Request) => {
    if (String(u).startsWith('https://api.revenuecat.com/')) {
      rcCalls++;
      return new Response(JSON.stringify({ subscriber: { entitlements: { pro: { expires_date: '2099-01-01T00:00:00Z' } } } }));
    }
    return okReply();
  };
  const e = { ...env, USAGE: kv, FREE_LIMIT: '0', PRO_LIMIT: '5', REVENUECAT_SECRET: 'sk_test' };
  assert.equal((await handle(postAs('subscriber-001'), e, fake as typeof fetch)).status, 200);
  assert.equal((await handle(postAs('subscriber-001'), e, fake as typeof fetch)).status, 200);
  assert.equal(rcCalls, 1);
  const expired = async (u: string | URL | Request) => String(u).includes('revenuecat')
    ? new Response(JSON.stringify({ subscriber: { entitlements: { pro: { expires_date: '2020-01-01T00:00:00Z' } } } })) : okReply();
  assert.equal((await handle(postAs('lapsed-0001'), e, expired as typeof fetch)).status, 402);
});

test('manual grant works without RevenueCat; no KV means unmetered', async () => {
  const kv = memKV();
  kv.m.set('grant:tester-0001', '1');
  assert.equal((await handle(postAs('tester-0001'), { ...env, USAGE: kv, FREE_LIMIT: '0', PRO_LIMIT: '3' }, okReply as typeof fetch)).status, 200);
  assert.equal((await handle(postAs('someone-0001'), { ...env, FREE_LIMIT: '0' }, okReply as typeof fetch)).status, 200);
});
