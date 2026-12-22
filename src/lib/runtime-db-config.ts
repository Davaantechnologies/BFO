const SSL_QUERY_PARAMS = ['sslmode', 'sslcert', 'sslkey', 'sslrootcert'] as const;

export function normalizeSslCaCertificate(value: string | undefined | null): string | undefined {
  const certificate = value?.trim();
  if (!certificate) return undefined;
  return certificate
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n');
}

export function stripPostgresSslQueryParameters(connectionString: string): string {
  const parsed = new URL(connectionString);
  for (const key of SSL_QUERY_PARAMS) parsed.searchParams.delete(key);
  return parsed.toString();
}

export interface ProductionDatabaseConfigInput {
  databaseUrl: string | undefined | null;
  sslVerification: string | undefined | null;
  caCertificate: string | undefined | null;
}

/**
 * Validate the production connection's security posture without opening a
 * network connection. This is safe to run during Next.js instrumentation.
 */
export function validateProductionDatabaseConfig(input: ProductionDatabaseConfigInput): {
  username: string;
  sslMode: string;
  caCertificate: string;
} {
  const databaseUrl = input.databaseUrl?.trim();
  if (!databaseUrl) throw new Error('BFO production requires DATABASE_URL.');

  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('BFO production DATABASE_URL is not a valid PostgreSQL URI.');
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('BFO production DATABASE_URL must use PostgreSQL.');
  }

  let username = '';
  try {
    username = decodeURIComponent(parsed.username);
  } catch {
    throw new Error('BFO production DATABASE_URL has an invalid username encoding.');
  }
  if (username !== 'bfo_app' && !username.startsWith('bfo_app.')) {
    throw new Error('BFO production DATABASE_URL must use the restricted bfo_app role.');
  }

  const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
  if (!['require', 'verify-ca', 'verify-full'].includes(sslMode)) {
    throw new Error('BFO production DATABASE_URL must require TLS (sslmode=require or stricter).');
  }
  if (input.sslVerification !== 'true') {
    throw new Error('BFO production must verify the PostgreSQL TLS certificate (PG_SSL_REJECT_UNAUTHORIZED=true).');
  }

  const caCertificate = normalizeSslCaCertificate(input.caCertificate);
  if (
    !caCertificate ||
    !caCertificate.includes('-----BEGIN CERTIFICATE-----') ||
    !caCertificate.includes('-----END CERTIFICATE-----')
  ) {
    throw new Error('BFO production requires the Supabase root CA PEM in PG_SSL_CA_CERT.');
  }

  return { username, sslMode, caCertificate };
}
