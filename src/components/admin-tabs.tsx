'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Building2, CreditCard, LayoutDashboard, ShieldCheck, Users } from 'lucide-react';

const TABS = [
  { href: '/admin', label: 'Overview', exact: true, icon: LayoutDashboard },
  { href: '/admin/organizations', label: 'Organizations', icon: Building2 },
  { href: '/admin/billing', label: 'Billing & trials', icon: CreditCard },
  { href: '/admin/users', label: 'Users', icon: Users },
  { href: '/admin/team', label: 'Platform team', icon: ShieldCheck },
];

/** Focused platform navigation styled to match BFO's selected-tab treatment. */
export function AdminTabs() {
  const pathname = usePathname();
  if (!pathname.startsWith('/admin')) return null;
  return (
    <nav
      aria-label="Platform navigation"
      className="mb-6 flex gap-1.5 overflow-x-auto rounded-2xl border border-ink-200 bg-white p-2 shadow-card no-print"
    >
      {TABS.map((tab) => {
        const active = tab.exact ? pathname === tab.href : pathname.startsWith(tab.href);
        const Icon = tab.icon;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className={`inline-flex shrink-0 items-center gap-2 rounded-xl border-2 px-3.5 py-2.5 text-sm font-semibold transition-all sm:px-4 ${
              active
                ? 'border-ink-900 bg-[#fff1e8] text-[#a55319] shadow-sm'
                : 'border-transparent bg-white text-ink-500 hover:bg-ink-50 hover:text-ink-800'
            }`}
          >
            <Icon size={15} strokeWidth={active ? 2.2 : 1.8} />
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
