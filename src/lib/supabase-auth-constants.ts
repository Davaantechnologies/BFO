export const BFO_SUPABASE_ACCESS_COOKIE = 'bfo_supabase_access';
export const BFO_SUPABASE_REFRESH_COOKIE = 'bfo_supabase_refresh';

export function getSupabaseAuthConfig(): { url: string; publishableKey: string } | null {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim().replace(/\/$/, '');
  const publishableKey = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  return url && publishableKey ? { url, publishableKey } : null;
}
