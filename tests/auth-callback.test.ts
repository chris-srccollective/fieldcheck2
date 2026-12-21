/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  authCallbackErrorMessage,
  isAuthCallbackUrl,
  parseAuthCallback,
} from '../src/engine/authCallback.ts';

test('auth callback URL detection', () => {
  assert.ok(isAuthCallbackUrl('brushline://auth-callback?code=abc'));
  assert.ok(isAuthCallbackUrl('brushline://auth-callback#access_token=x'));
  assert.ok(isAuthCallbackUrl('BRUSHLINE://AUTH-CALLBACK'));
  assert.ok(!isAuthCallbackUrl('brushline://groups'));
  assert.ok(!isAuthCallbackUrl('https://example.com/auth-callback?code=abc'));
  assert.ok(!isAuthCallbackUrl(null));
  assert.ok(!isAuthCallbackUrl(''));
});

test('parses PKCE code from query', () => {
  const cb = parseAuthCallback('brushline://auth-callback?code=pkce-code-123');
  assert.equal(cb.code, 'pkce-code-123');
  assert.equal(cb.accessToken, null);
  assert.equal(cb.error, null);
});

test('parses implicit tokens and type from fragment', () => {
  const cb = parseAuthCallback(
    'brushline://auth-callback#access_token=at&refresh_token=rt&type=magiclink&expires_in=3600',
  );
  assert.equal(cb.accessToken, 'at');
  assert.equal(cb.refreshToken, 'rt');
  assert.equal(cb.type, 'magiclink');
  assert.equal(cb.code, null);
});

test('query wins over fragment; errors parse from either', () => {
  const cb = parseAuthCallback('brushline://auth-callback?code=q#code=f&error=access_denied&error_description=Email+link+is+invalid+or+has+expired');
  assert.equal(cb.code, 'q');
  assert.equal(cb.error, 'access_denied');
  assert.match(authCallbackErrorMessage(cb), /expired or was already used/);
});

test('empty and malformed URLs parse to all-null without throwing', () => {
  for (const url of ['', 'brushline://auth-callback', 'not a url', 'brushline://auth-callback?']) {
    const cb = parseAuthCallback(url);
    assert.equal(cb.code, null);
    assert.equal(cb.accessToken, null);
    assert.equal(cb.error, null);
  }
});
