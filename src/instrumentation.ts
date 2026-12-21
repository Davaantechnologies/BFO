export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (process.env.NODE_ENV === 'production') {
      const githubCiCompatibility = process.env.GITHUB_ACTIONS === 'true'
        && process.env.BFO_ALLOW_LEGACY_AUTH_FOR_CI === 'true';
      if (process.env.BFO_AUTH_PROVIDER !== 'supabase' && !githubCiCompatibility) {
        throw new Error('Production BFO must use Supabase Auth; legacy custom sessions are disabled for production.');
      }
      if (!githubCiCompatibility) {
        if (process.env.BFO_DB_AUTO_MIGRATE === 'true') {
          throw new Error('Production schema migrations must run as a separate migration job, never as the app runtime.');
        }
        if (!process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()) {
          throw new Error('Production BFO requires NEXT_PUBLIC_SUPABASE_URL.');
        }
        if (!(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()
          || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim())) {
          throw new Error('Production BFO requires the Supabase publishable API key (never a service_role key in NEXT_PUBLIC_*).');
        }

        const { assertRuntimeDatabaseRole } = await import('./lib/db');
        await assertRuntimeDatabaseRole();
      }
    }

    const { ensureSeeded } = await import('./lib/bootstrap');
    try {
      await ensureSeeded();
    } catch (e) {
      console.error('[bfo] bootstrap seed failed', e);
    }
  }
}
