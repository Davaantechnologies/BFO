import test from 'node:test';
import assert from 'node:assert/strict';
import { isSameOriginRequest } from '../src/lib/request-origin';

test('allows same-origin state-changing requests', () => {
  const req = new Request('https://bfo.example/api/invoices', {
    method: 'POST',
    headers: { origin: 'https://bfo.example' },
  });
  assert.equal(isSameOriginRequest(req, { requireOrigin: true }), true);
});

test('rejects cross-origin writes even when forwarded headers claim the attacker origin', () => {
  const req = new Request('https://bfo.example/api/invoices', {
    method: 'POST',
    headers: {
      origin: 'https://attacker.example',
      host: 'attacker.example',
      'x-forwarded-host': 'attacker.example',
      'x-forwarded-proto': 'https',
    },
  });
  assert.equal(isSameOriginRequest(req, { requireOrigin: true }), false);
});

test('does not trust forwarded headers to redefine the application origin', () => {
  const req = new Request('https://bfo.example/api/invoices', {
    method: 'POST',
    headers: {
      origin: 'https://bfo.example',
      'x-forwarded-host': 'attacker.example',
      'x-forwarded-proto': 'http',
    },
  });
  assert.equal(isSameOriginRequest(req, { requireOrigin: true }), true);
});

test('requires Origin for state-changing production requests', () => {
  const req = new Request('https://bfo.example/api/invoices', { method: 'POST' });
  assert.equal(isSameOriginRequest(req, { requireOrigin: true }), false);
});

test('permits originless non-browser requests only when the caller explicitly disables strict mode', () => {
  const req = new Request('https://bfo.example/api/invoices', { method: 'POST' });
  assert.equal(isSameOriginRequest(req, { requireOrigin: false }), true);
});

test('rejects Fetch Metadata cross-site requests', () => {
  const req = new Request('https://bfo.example/api/invoices', {
    method: 'POST',
    headers: {
      origin: 'https://bfo.example',
      'sec-fetch-site': 'cross-site',
    },
  });
  assert.equal(isSameOriginRequest(req, { requireOrigin: true }), false);
});

test('supports an explicitly configured public origin behind a reverse proxy', () => {
  const req = new Request('http://internal:3000/api/invoices', {
    method: 'POST',
    headers: { origin: 'https://bfo.example' },
  });
  assert.equal(isSameOriginRequest(req, {
    requireOrigin: true,
    appOrigin: 'https://bfo.example',
  }), true);
});

test('rejects malformed and non-HTTP origins', () => {
  const malformed = new Request('https://bfo.example/api/invoices', {
    method: 'POST',
    headers: { origin: 'not-an-origin' },
  });
  const opaque = new Request('https://bfo.example/api/invoices', {
    method: 'POST',
    headers: { origin: 'null' },
  });
  assert.equal(isSameOriginRequest(malformed, { requireOrigin: true }), false);
  assert.equal(isSameOriginRequest(opaque, { requireOrigin: true }), false);
});

test('keeps safe methods usable without an Origin header', () => {
  for (const method of ['GET', 'HEAD', 'OPTIONS']) {
    const req = new Request('https://bfo.example/api/invoices', { method });
    assert.equal(isSameOriginRequest(req, { requireOrigin: true }), true);
  }
});
