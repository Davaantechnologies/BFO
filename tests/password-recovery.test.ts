import test from 'node:test';
import assert from 'node:assert/strict';

const mutableEnv = process.env as unknown as Record<string, string | undefined>;
import {
  isValidRecoveryPassword,
  isValidRecoveryTokenHash,
  normalizeRecoveryEmail,
  passwordRecoveryRedirectUrl,
} from '../src/lib/password-recovery';

test('normalizes valid recovery email addresses', () => {
  assert.equal(normalizeRecoveryEmail('  USER@Example.com '), 'user@example.com');
  assert.equal(normalizeRecoveryEmail('not-an-email'), null);
  assert.equal(normalizeRecoveryEmail(''), null);
  assert.equal(normalizeRecoveryEmail('x'.repeat(255) + '@example.com'), null);
});

test('requires a strong non-empty recovery password between 12 and 72 characters', () => {
  assert.equal(isValidRecoveryPassword('correct horse battery staple'), true);
  assert.equal(isValidRecoveryPassword('short'), false);
  assert.equal(isValidRecoveryPassword('            '), false);
  assert.equal(isValidRecoveryPassword('x'.repeat(73)), false);
  assert.equal(isValidRecoveryPassword(undefined), false);
});

test('builds a fixed reset path from the configured application origin', () => {
  const previous = process.env.BFO_APP_ORIGIN;
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.BFO_APP_ORIGIN = 'https://bfo.example';
  mutableEnv.NODE_ENV = 'production';
  try {
    assert.equal(passwordRecoveryRedirectUrl('https://internal.example/api/auth/password-reset/request'), 'https://bfo.example/reset-password');
  } finally {
    if (previous === undefined) delete process.env.BFO_APP_ORIGIN;
    else process.env.BFO_APP_ORIGIN = previous;
    if (previousNodeEnv === undefined) delete mutableEnv.NODE_ENV;
    else mutableEnv.NODE_ENV = previousNodeEnv;
  }
});

test('rejects unsafe configured recovery redirects', () => {
  const previous = process.env.BFO_APP_ORIGIN;
  const previousNodeEnv = process.env.NODE_ENV;
  mutableEnv.NODE_ENV = 'production';
  process.env.BFO_APP_ORIGIN = 'http://bfo.example';
  try {
    assert.throws(() => passwordRecoveryRedirectUrl('https://internal.example/api/auth/password-reset/request'));
  } finally {
    if (previous === undefined) delete process.env.BFO_APP_ORIGIN;
    else process.env.BFO_APP_ORIGIN = previous;
    if (previousNodeEnv === undefined) delete mutableEnv.NODE_ENV;
    else mutableEnv.NODE_ENV = previousNodeEnv;
  }
});

test('accepts only structurally valid opaque recovery token hashes', () => {
  assert.equal(isValidRecoveryTokenHash('a'.repeat(64)), true);
  assert.equal(isValidRecoveryTokenHash('a'.repeat(20)), true);
  assert.equal(isValidRecoveryTokenHash('short'), false);
  assert.equal(isValidRecoveryTokenHash('x'.repeat(513)), false);
  assert.equal(isValidRecoveryTokenHash('not a token hash'), false);
  assert.equal(isValidRecoveryTokenHash(null), false);
});
