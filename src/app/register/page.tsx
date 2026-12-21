import Link from 'next/link';
import { RegisterForm } from '@/components/register-form';

export const metadata = { title: 'Create account · Business Finance OS' };

export default function RegisterPage() {
  if (process.env.BFO_AUTH_PROVIDER === 'supabase') {
    return (
      <main className="min-h-screen bg-ink-50 flex items-center justify-center px-4 py-10">
        <section className="card w-full max-w-lg p-6 sm:p-8 text-center">
          <h1 className="text-xl font-bold text-ink-900">BFO is invite-only</h1>
          <p className="mt-2 text-sm text-ink-500">
            Public registration is disabled during the secured production rollout. Use the invitation sent by your platform administrator.
          </p>
          <Link href="/login" className="btn-primary mt-6 inline-flex">Go to sign in</Link>
        </section>
      </main>
    );
  }
  return <RegisterForm />;
}
