export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (process.env.NODE_ENV === 'production') {
      if (process.env.BFO_AUTH_PROVIDER !== 'supabase') {
        throw new Error('Production BFO must use Supabase Auth; legacy custom sessions are disabled for production.');
      }
      const { assertRuntimeDatabaseRole } = await import('./lib/db');
      await assertRuntimeDatabaseRole();
    }
    const { ensureSeeded } = await import('./lib/bootstrap');
    try {
      await ensureSeeded();
    } catch (e) {
      console.error('[bfo] bootstrap seed failed', e);
    }
  }
}
