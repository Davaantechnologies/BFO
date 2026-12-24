import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const confirmationApi = new URL('../src/app/api/auth/password-reset/confirm/route.ts', import.meta.url);
const confirmationUi = new URL('../src/components/recovery-link-confirmation.tsx', import.meta.url);

test('recovery confirmation endpoint is POST-only so GET prefetch cannot consume tokens', async () => {
  const source = await readFile(confirmationApi, 'utf8');
  assert.match(source, /export async function POST\(/);
  assert.doesNotMatch(source, /export async function GET\(/);
  assert.match(source, /auth\/v1\/verify/);
});

test('landing page waits for an explicit user action before exchanging the token', async () => {
  const source = await readFile(confirmationUi, 'utf8');
  assert.match(source, /onClick=\{continueToReset\}/);
  assert.match(source, /window\.location\.hash/);
  assert.match(source, /password-reset\/confirm/);
  assert.doesNotMatch(source, /useEffect\s*\(/);
});

test('reused and expired tokens receive a safe recovery error', async () => {
  const source = await readFile(confirmationApi, 'utf8');
  assert.match(source, /invalid, expired, or has already been used/);
  assert.match(source, /if \(!verified\.ok\)/);
  assert.match(source, /cache: 'no-store'/);
});
