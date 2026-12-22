import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeSslCaCertificate,
  stripPostgresSslQueryParameters,
  validateProductionDatabaseConfig,
} from '../src/lib/runtime-db-config';

const CA = '-----BEGIN CERTIFICATE-----\nTEST-CA\n-----END CERTIFICATE-----';
const VALID_URL = 'postgresql://bfo_app.bkpwjmkihciwzacxghyj:encoded%40password@aws-1-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require&application_name=bfo';

function validConfig(overrides: Partial<Parameters<typeof validateProductionDatabaseConfig>[0]> = {}) {
  return {
    databaseUrl: VALID_URL,
    sslVerification: 'true',
    caCertificate: CA,
    ...overrides,
  };
}

test('accepts the restricted Supabase pooler role with strict TLS and a root CA', () => {
  const result = validateProductionDatabaseConfig(validConfig());
  assert.equal(result.username, 'bfo_app.bkpwjmkihciwzacxghyj');
  assert.equal(result.sslMode, 'require');
  assert.equal(result.caCertificate, CA);
});

test('rejects a privileged postgres connection role', () => {
  assert.throws(
    () => validateProductionDatabaseConfig(validConfig({
      databaseUrl: VALID_URL.replace('bfo_app.bkpwjmkihciwzacxghyj', 'postgres'),
    })),
    /restricted bfo_app role/,
  );
});

test('rejects non-PostgreSQL or malformed connection strings', () => {
  assert.throws(() => validateProductionDatabaseConfig(validConfig({ databaseUrl: 'https://example.com' })));
  assert.throws(() => validateProductionDatabaseConfig(validConfig({ databaseUrl: 'not-a-url' })));
});

test('rejects missing or weak TLS configuration', () => {
  assert.throws(() => validateProductionDatabaseConfig(validConfig({
    databaseUrl: VALID_URL.replace('sslmode=require', 'sslmode=prefer'),
  })), /must require TLS/);
  assert.throws(() => validateProductionDatabaseConfig(validConfig({ sslVerification: 'false' })), /must verify/);
  assert.throws(() => validateProductionDatabaseConfig(validConfig({ caCertificate: '' })), /root CA PEM/);
});

test('normalizes escaped newlines in a dashboard-pasted PEM', () => {
  assert.equal(normalizeSslCaCertificate('-----BEGIN CERTIFICATE-----\\nTEST-CA\\n-----END CERTIFICATE-----'), CA);
});

test('removes only SSL query parameters before handing the URI to node-postgres', () => {
  const source = 'postgresql://bfo_app.ref:pass@pooler.example:6543/postgres?sslmode=require&sslrootcert=%2Ftmp%2Fca.pem&application_name=bfo';
  const stripped = new URL(stripPostgresSslQueryParameters(source));
  assert.equal(stripped.searchParams.has('sslmode'), false);
  assert.equal(stripped.searchParams.has('sslrootcert'), false);
  assert.equal(stripped.searchParams.get('application_name'), 'bfo');
});
