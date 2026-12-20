'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';

/**
 * Sends workspace owners through the onboarding wizard until the org has
 * `onboarded_at` set. Staff members are not blocked (the owner completes setup).
 */
export function OnboardingGate({
  done,
  isOwner,
  children,
}: {
  done: boolean;
  isOwner: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const inAdminArea = pathname.startsWith('/admin');
  const needsOnboarding = !inAdminArea && isOwner && !done && pathname !== '/onboarding';

  useEffect(() => {
    if (needsOnboarding) router.replace('/onboarding');
  }, [needsOnboarding, router]);

  if (needsOnboarding) return null;
  return <>{children}</>;
}
