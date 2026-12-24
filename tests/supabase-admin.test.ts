import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabaseAuthUser, deleteSupabaseAuthUser } from '../src/lib/supabase-admin';

const ENV_KEYS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
] as const;

function withEnv(values: Partial<Record<(typeof ENV_KEYS)[number], string>>, run: () => Promise<void>) {
  const previous = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  for (const key of ENV_KEYS) {
    if (values[key] === undefined) delete process.env[key];
    else process.env[key] = values[key];
  }
  return run().finally(() => {
    for (const key of ENV_KEYS) {
      const value = previous[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test('Supabase Auth provisioning fails closed when the server secret is missing', async () => {
  await withEnv({
    NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    SUPABASE_SECRET_KEY: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
  }, async () => {
    await assert.rejects(
      createSupabaseAuthUser({ email: 'person@example.com', password: 'temporary-password', name: 'Person' }),
      /Add SUPABASE_SECRET_KEY/,
    );
  });
});

test('creates a confirmed Supabase Auth user using only the server secret key', async () => {
  await withEnv({
    NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    SUPABASE_SECRET_KEY: 'sb_secret_server_only_test',
    SUPABASE_SERVICE_ROLE_KEY: '',
  }, async () => {
    const originalFetch = globalThis.fetch;
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedInit = init;
      return new Response(JSON.stringify({
        id: '11111111-2222-4333-8444-555555555555',
        email: 'person@example.com',
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;

    try {
      const user = await createSupabaseAuthUser({
        email: 'Person@Example.com',
        password: 'temporary-password',
        name: 'Person Name',
      });
      assert.equal(user.id, '11111111-2222-4333-8444-555555555555');
      assert.equal(user.email, 'person@example.com');
      assert.equal(capturedUrl, 'https://project.supabase.co/auth/v1/admin/users');
      assert.equal((capturedInit?.headers as Record<string, string>).apikey, 'sb_secret_server_only_test');
      assert.equal('Authorization' in (capturedInit?.headers as Record<string, string>), false);
      const body = JSON.parse(String(capturedInit?.body));
      assert.equal(body.email, 'person@example.com');
      assert.equal(body.email_confirm, true);
      assert.equal(body.password, 'temporary-password');
      assert.equal(body.user_metadata.name, 'Person Name');
      assert.equal(capturedInit?.cache, 'no-store');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test('deletes a newly created Supabase Auth user during rollback', async () => {
  await withEnv({
    NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    SUPABASE_SECRET_KEY: 'sb_secret_server_only_test',
    SUPABASE_SERVICE_ROLE_KEY: '',
  }, async () => {
    const originalFetch = globalThis.fetch;
    let requestUrl = '';
    let requestInit: RequestInit | undefined;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      requestUrl = String(input);
      requestInit = init;
      return new Response(null, { status: 204 });
    }) as typeof fetch;

    try {
      await deleteSupabaseAuthUser('user-id/with-special-char');
      assert.equal(requestUrl, 'https://project.supabase.co/auth/v1/admin/users/user-id%2Fwith-special-char');
      assert.equal(requestInit?.method, 'DELETE');
      assert.equal('Authorization' in (requestInit?.headers as Record<string, string>), false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});


test('keeps Authorization Bearer for legacy service_role JWT keys', async () => {
  await withEnv({
    NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    SUPABASE_SECRET_KEY: '',
    SUPABASE_SERVICE_ROLE_KEY: 'legacy-service-role-jwt',
  }, async () => {
    const originalFetch = globalThis.fetch;
    let capturedHeaders: Record<string, string> | undefined;
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedHeaders = init?.headers as Record<string, string>;
      return new Response(JSON.stringify({
        id: '11111111-2222-4333-8444-555555555555',
        email: 'person@example.com',
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;

    try {
      await createSupabaseAuthUser({
        email: 'person@example.com',
        password: 'temporary-password',
        name: 'Person',
      });
      assert.equal(capturedHeaders?.apikey, 'legacy-service-role-jwt');
      assert.equal(capturedHeaders?.Authorization, 'Bearer legacy-service-role-jwt');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
