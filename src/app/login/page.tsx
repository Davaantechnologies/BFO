import { LoginForm } from '@/components/login-form';

export const metadata = { title: 'Sign in · Business Finance OS' };

export default function LoginPage() {
  // Demo accounts exist only when the demo seed is explicitly enabled —
  // production checkouts never see them.
  const demoEnabled = process.env.NODE_ENV !== 'production' && process.env.BFO_ENABLE_DEMO_SEED === 'true';
  const inviteOnly = process.env.BFO_AUTH_PROVIDER === 'supabase';
  return <LoginForm demoEnabled={demoEnabled} inviteOnly={inviteOnly} />;
}
