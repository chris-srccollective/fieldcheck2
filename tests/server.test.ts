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

test("passes Anthropic's reason through", async () => {
  const lowCredit = async () => new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }), { status: 400 });
  const res = await handle(post({ image: img }), env, lowCredit as typeof fetch);
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /400: Your credit balance is too low/);
});
