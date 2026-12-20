'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Activity, Building2, CreditCard, LayoutDashboard, ShieldCheck, Users } from 'lucide-react';

const TABS = [
  { href: '/admin', label: 'Overview', exact: true, icon: LayoutDashboard },
  { href: '/admin/organizations', label: 'Organizations', icon: Building2 },
  { href: '/admin/billing', label: 'Billing & trials', icon: CreditCard },
  { href: '/admin/users', label: 'Users', icon: Users },
  { href: '/admin/team', label: 'Platform team', icon: ShieldCheck },
];

/** Focused platform navigation with the same visual hierarchy as the merchant workspace. */
export function AdminTabs() {
  const pathname = usePathname();
  if (!pathname.startsWith('/admin')) return null;
  return (
    <nav aria-label="Platform navigation" className="mb-6 flex gap-1 overflow-x-auto rounded-2xl border border-ink-200 bg-white p-1.5 shadow-card no-print">
      {TABS.map((t) => {
        const active = t.exact ? pathname === t.href : pathname.startsWith(t.href);
        const Icon = t.icon;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? 'page' : undefined}
            className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors sm:px-4 ${
              active ? 'bg-brand-50 text-brand-800 ring-1 ring-brand-100' : 'text-ink-500 hover:bg-ink-50 hover:text-ink-800'
            }`}
          >
            <Icon size={15} />
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
