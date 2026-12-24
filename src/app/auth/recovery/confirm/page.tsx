import type { Metadata } from 'next';
import { RecoveryLinkConfirmation } from '@/components/recovery-link-confirmation';

export const metadata: Metadata = {
  title: 'Confirm password reset',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export const dynamic = 'force-dynamic';

export default function RecoveryConfirmationPage() {
  return <RecoveryLinkConfirmation />;
}
