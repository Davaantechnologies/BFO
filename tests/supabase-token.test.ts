import test from 'node:test';
import assert from 'node:assert/strict';
import { readJwtExpirySeconds, shouldRefreshSupabaseAccessToken } from '../src/lib/supabase-token';

function tokenWithClaims(claims: Record<string, unknown>): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `header.${payload}.signature`;
}

test('reads exp from a base64url JWT payload', () => {
  assert.equal(readJwtExpirySeconds(tokenWithClaims({ sub: 'user-1', exp: 2_000_000_000 })), 2_000_000_000);
});

test('does not refresh an access token with more than the safety window remaining', () => {
  const token = tokenWithClaims({ exp: 2_000 });
  assert.equal(shouldRefreshSupabaseAccessToken(token, 1_000_000, 90_000), false);
});

test('refreshes expired and near-expiry tokens', () => {
  assert.equal(shouldRefreshSupabaseAccessToken(tokenWithClaims({ exp: 100 }), 100_000, 90_000), true);
  assert.equal(shouldRefreshSupabaseAccessToken(tokenWithClaims({ exp: 190 }), 100_000, 90_000), true);
});

test('treats malformed or missing tokens as refresh candidates, never as authenticated', () => {
  assert.equal(readJwtExpirySeconds('not-a-jwt'), null);
  assert.equal(shouldRefreshSupabaseAccessToken('not-a-jwt', 100_000), true);
  assert.equal(shouldRefreshSupabaseAccessToken(null, 100_000), true);
});
