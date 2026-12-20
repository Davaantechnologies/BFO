'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  { href: '/admin', label: 'Overview', exact: true },
  { href: '/admin/organizations', label: 'Organizations' },
  { href: '/admin/billing', label: 'Billing & trials' },
  { href: '/admin/users', label: 'Users' },
  { href: '/admin/team', label: 'Platform team' },
];

/** Section navigation for the platform area — shared by every /admin page. */
export function AdminTabs() {
  const pathname = usePathname();
  if (!pathname.startsWith('/admin')) return null;
  return (
    <div className="mb-6 flex gap-1 overflow-x-auto border-b border-ink-200 no-print">
      {TABS.map((t) => {
        const active = t.exact ? pathname === t.href : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            className={`relative whitespace-nowrap px-4 py-2.5 text-sm font-semibold transition-colors ${
              active ? 'text-brand-700' : 'text-ink-500 hover:text-ink-800'
            }`}
          >
            {t.label}
            {active ? (
              <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-brand-600" />
            ) : null}
          </Link>
        );
      })}
    </div>
  );
}
