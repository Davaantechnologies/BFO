export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (process.env.NODE_ENV === 'production') {
      const githubCiCompatibility = process.env.GITHUB_ACTIONS === 'true'
        && process.env.BFO_ALLOW_LEGACY_AUTH_FOR_CI === 'true';
      if (process.env.BFO_AUTH_PROVIDER !== 'supabase' && !githubCiCompatibility) {
        throw new Error('Production BFO must use Supabase Auth; legacy custom sessions are disabled for production.');
      }
      if (process.env.BFO_AUTH_PROVIDER === 'supabase') {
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
