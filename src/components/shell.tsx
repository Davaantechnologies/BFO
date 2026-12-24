'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { NotificationBell } from '@/components/notification-bell';
import { SearchPalette } from '@/components/search-palette';
import { ShortcutsManager } from '@/components/shortcuts-manager';
import { usePathname, useRouter } from 'next/navigation';
import { Search, Keyboard, Palette, Wallet, Bot,
  LayoutDashboard, ReceiptText, ShoppingCart, Package, Boxes, Users, Truck,
  Calculator, Landmark, Sparkles, Briefcase, ShieldCheck, Settings, LogOut,
  Menu, X, ChevronDown, Building2, UserRound, FileText, ScanLine, BookOpenCheck,
} from 'lucide-react';
import { useToast } from './toast';
import { initials } from '@/lib/format';

export interface ShellUser {
  name: string;
  email: string;
  type: string;
  title?: string | null;
  is_superadmin?: number;
}
export interface ShellMembership {
  org_id: string;
  role: string;
  org_name: string;
}

const NAV: Array<{
  section: string;
  items: Array<{
    href: string;
    label: string;
    icon: React.ElementType;
    roles?: string[];
    match?: (p: string) => boolean;
  }>;
}> = [
  {
    section: 'Business',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { href: '/pos', label: 'POS Billing', icon: ScanLine },
      { href: '/invoices', label: 'Invoices', icon: ReceiptText, match: (p) => p.startsWith('/invoices') },
      { href: '/purchases', label: 'Purchases', icon: ShoppingCart, match: (p) => p.startsWith('/purchases') },
      { href: '/products', label: 'Products', icon: Package, match: (p) => p.startsWith('/products') },
      { href: '/inventory', label: 'Inventory', icon: Boxes },
      { href: '/customers', label: 'Customers', icon: Users, match: (p) => p.startsWith('/customers') },
      { href: '/suppliers', label: 'Suppliers', icon: Truck, match: (p) => p.startsWith('/suppliers') },
    ],
  },
  {
    section: 'Finance',
    items: [
      { href: '/accounting', label: 'Accounting', icon: Calculator, match: (p) => p.startsWith('/accounting'), roles: ['OWNER', 'MANAGER', 'ACCOUNTANT'] },
      { href: '/gst', label: 'GST & Compliance', icon: Landmark, match: (p) => p.startsWith('/gst'), roles: ['OWNER', 'MANAGER', 'ACCOUNTANT'] },
      { href: '/insights', label: 'AI Insights', icon: Sparkles },
      { href: '/expenses', label: 'Expenses', icon: Wallet },
      { href: '/invoice-design', label: 'Invoice design', icon: Palette },
      { href: '/assistant', label: 'AI Assistant', icon: Bot },
    ],
  },
  {
    section: 'Professional Services',
    items: [
      { href: '/console', label: 'Console', icon: Briefcase, match: (p) => p.startsWith('/console') },
    ],
  },
  {
    section: 'Workspace',
    items: [
      { href: '/team', label: 'Team & Audit', icon: ShieldCheck, match: (p) => p.startsWith('/team'), roles: ['OWNER', 'MANAGER'] },
      { href: '/settings', label: 'Settings', icon: Settings, roles: ['OWNER', 'MANAGER', 'ACCOUNTANT'] },
      { href: '/settings/devices', label: 'Devices & scanners', icon: ScanLine, roles: ['OWNER', 'MANAGER', 'ACCOUNTANT'] },
    ],
  },
];

/** Free-trial countdown + suspended-workspace notice (below the topbar). */
function TrialBanner({ trialEndsAt, orgStatus }: { trialEndsAt?: string | null; orgStatus?: string | null }) {
  if (orgStatus === 'SUSPENDED') {
    return (
      <div className="border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-center text-xs font-medium text-destructive no-print">
        This workspace has been suspended by the platform administrator. Contact support@gensolutions.in.
      </div>
    );
  }
  if (!trialEndsAt) return null;
  const msLeft = new Date(trialEndsAt).getTime() - Date.now();
  const days = Math.ceil(msLeft / 86400000);
  if (msLeft <= 0) {
    return (
      <div className="border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-center text-xs font-medium no-print">
        <span className="text-destructive">Your 1-month free trial has ended.</span>{' '}
        <Link href="/settings" className="underline underline-offset-2">
          Choose a plan to keep billing — your data is safe.
        </Link>
      </div>
    );
  }
  if (days > 7) return null;
  return (
    <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-center text-xs font-medium no-print">
      <span className="text-amber-600">Free trial: {days} day{days === 1 ? '' : 's'} left.</span>{' '}
      <Link href="/settings" className="underline underline-offset-2">
        Upgrade anytime
      </Link>
    </div>
  );
}

export function AppShell({
  user,
  memberships,
  activeOrg,
  logoUrl,
  hasPlatformAccess = false,
  trialEndsAt = null,
  orgStatus = null,
  children,
}: {
  user: ShellUser;
  memberships: ShellMembership[];
  activeOrg: ShellMembership | null;
  logoUrl?: string | null;
  hasPlatformAccess?: boolean;
  trialEndsAt?: string | null;
  orgStatus?: string | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { toast } = useToast();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [orgOpen, setOrgOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const role = activeOrg?.role || (hasPlatformAccess ? 'PLATFORM_ADMIN' : 'STAFF');
  const multiOrg = memberships.length > 1;
  // Platform area gets its own focused navigation — no merchant modules.
  const adminMode = hasPlatformAccess && pathname.startsWith('/admin');

  async function switchOrg(orgId: string) {
    setOrgOpen(false);
    try {
      const res = await fetch('/api/session/org', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ orgId }),
      });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      toast('error', 'Could not switch workspace');
    }
  }

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  const nav = (
    <nav className="flex h-full flex-col gap-1 overflow-y-auto px-3 py-4">
      <div className="mb-4 flex items-center gap-2.5 px-2">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt="" className="h-9 w-9 rounded-lg bg-white object-contain p-0.5 shadow" />
        ) : (
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-sm font-black text-white shadow">
            B
          </div>
        )}
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-white leading-tight">Business Finance OS</p>
          <p className="text-[10px] uppercase tracking-widest text-brand-300">DAVAN Technologies</p>
        </div>
      </div>

      {(adminMode ? [] : NAV).map((group) => {
        const items = group.items.filter((i) => !i.roles || i.roles.includes(role));
        if (!items.length) return null;
        return (
          <div key={group.section} className="mb-3">
            <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-ink-400">
              {group.section}
            </p>
            {items.map((item) => {
              const active = item.match ? item.match(pathname) : pathname === item.href;
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`mb-0.5 flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-brand-50 text-brand-700 font-semibold'
                      : 'text-ink-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon size={16} className="shrink-0" />
                  {item.label}
                  {active ? (
                    <span className="ml-auto h-1.5 w-1.5 rounded-full bg-brand-500" aria-hidden />
                  ) : null}
                </Link>
              );
            })}
          </div>
        );
      })}

      {hasPlatformAccess ? (
        <div className="mb-3">
          <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-widest text-brand-400">
            Platform
          </p>
          {[
            { href: '/admin', label: 'Overview', match: (p: string) => p === '/admin' },
            { href: '/admin/organizations', label: 'Organizations', match: (p: string) => p.startsWith('/admin/organizations') },
            { href: '/admin/billing', label: 'Billing & trials', match: (p: string) => p.startsWith('/admin/billing') },
            { href: '/admin/users', label: 'Users', match: (p: string) => p.startsWith('/admin/users') },
            { href: '/admin/team', label: 'Platform team', match: (p: string) => p.startsWith('/admin/team') },
          ].map((item) => {
            const active = item.match(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`mb-0.5 flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active ? 'bg-brand-50 text-brand-700 font-semibold' : 'text-ink-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <ShieldCheck size={16} className="shrink-0" />
                {item.label}
                {active ? <span className="ml-auto h-1.5 w-1.5 rounded-full bg-brand-500" aria-hidden /> : null}
              </Link>
            );
          })}
            {adminMode && memberships.length > 0 ? (
              <Link
                href="/dashboard"
                onClick={() => setMobileOpen(false)}
                className="mt-1 flex items-center gap-2.5 rounded-lg border-t border-white/10 px-3 pt-3 text-sm font-medium text-brand-300 hover:bg-white/10 hover:text-white"
              >
                <Building2 size={16} className="shrink-0" />
                My merchant workspace
              </Link>
            ) : null}
        </div>
      ) : null}

      <div className="mt-auto space-y-2 pt-4">
        {adminMode ? null : (
        <div className="rounded-lg bg-white/5 p-3">
          <p className="text-[11px] font-semibold text-brand-300 flex items-center gap-1.5">
            <Sparkles size={12} /> AI Assistant
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-400">
            Ask your books anything — overdue, GST dues, stock alerts — or generate fresh insights.
          </p>
          <Link
            href="/assistant"
            onClick={() => setMobileOpen(false)}
            className="mt-2 inline-block text-[11px] font-semibold text-white hover:underline"
          >
            Open assistant →
          </Link>
        </div>
        )}
        <button onClick={logout} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-ink-400 hover:bg-white/10 hover:text-white">
          <LogOut size={16} /> Sign out
        </button>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col bg-ink-950 lg:flex no-print">{nav}</aside>

      {/* Mobile sidebar */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden no-print">
          <div className="absolute inset-0 bg-ink-950/60" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 bg-ink-950 shadow-xl">
            <button className="absolute right-3 top-3 text-ink-400" onClick={() => setMobileOpen(false)} aria-label="Close menu">
              <X size={20} />
            </button>
            {nav}
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-60">
        {/* Topbar */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-ink-200 bg-white/90 px-4 backdrop-blur no-print">
          <button className="btn-ghost rounded-lg p-1.5 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu size={20} />
          </button>

          <div className="flex items-center gap-2">
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoUrl} alt="" className="h-6 w-6 rounded object-contain ring-1 ring-ink-200 lg:hidden" />
            ) : null}
            {adminMode ? (
              <span className="flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-brand-700">
                <ShieldCheck size={13} /> Platform administration
              </span>
            ) : (
            <span className="hidden text-xs font-semibold uppercase tracking-wide text-ink-400 sm:inline">
              Workspace
            </span>
            )}
            <div className="relative">
              {activeOrg ? (
                <button
                  onClick={() => setOrgOpen(!orgOpen)}
                  className="flex max-w-[220px] items-center gap-1.5 rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-sm font-semibold text-ink-800 hover:bg-ink-50"
                >
                  <Building2 size={14} className="text-brand-600 shrink-0" />
                  <span className="truncate">{activeOrg.org_name}</span>
                  {(multiOrg || memberships.length > 0) && <ChevronDown size={14} className="text-ink-400 shrink-0" />}
                </button>
              ) : hasPlatformAccess ? (
                <Link href="/admin/organizations" className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-2.5 py-1.5 text-sm font-semibold text-brand-800 hover:bg-brand-100">
                  <Building2 size={14} className="shrink-0" />
                  <span>Manage workspaces</span>
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-ink-200 bg-ink-50 px-2.5 py-1.5 text-sm font-semibold text-ink-500">
                  <Building2 size={14} className="shrink-0" /> No workspace assigned
                </span>
              )}
              {orgOpen ? (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setOrgOpen(false)} />
                  <div className="absolute left-0 top-full z-20 mt-1 w-72 rounded-lg border border-ink-200 bg-white p-1.5 shadow-pop">
                    <p className="px-2 py-1.5 text-[10px] font-bold uppercase tracking-widest text-ink-400">
                      Your workspaces
                    </p>
                    {memberships.map((m) => (
                      <button
                        key={m.org_id}
                        onClick={() => switchOrg(m.org_id)}
                        className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm hover:bg-ink-50 ${
                          m.org_id === activeOrg?.org_id ? 'bg-brand-50 text-brand-700 font-semibold' : 'text-ink-700'
                        }`}
                      >
                        <span className="truncate">{m.org_name}</span>
                        <span className="shrink-0 rounded bg-ink-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-ink-500">
                          {m.role}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
            {role === 'ACCOUNTANT' ? (
              <span className="hidden rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-violet-700 sm:inline">
                Professional mode
              </span>
            ) : null}
          </div>

          <div className="ml-auto flex items-center gap-3">
            {adminMode ? null : <NotificationBell />}
            {adminMode ? null : (
            <button
              onClick={() => window.dispatchEvent(new Event('bfo:open-search'))}
              className="flex items-center gap-2 rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-ink-500 hover:bg-ink-50 hover:text-ink-800"
              title="Unified search (Ctrl/⌘ + K)"
            >
              <Search size={15} />
              <span className="hidden md:inline">Search</span>
              <kbd className="hidden rounded border border-ink-200 bg-ink-50 px-1 py-0.5 text-[9px] font-bold text-ink-400 lg:inline">
                {typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘K' : 'Ctrl K'}
              </kbd>
            </button>
            )}
            {adminMode ? null : (
            <Link href="/purchases/ocr" className="hidden btn-secondary btn-sm md:inline-flex" title="AI capture a purchase invoice">
              <ScanLine size={14} /> OCR Capture
            </Link>
            )}
            <div className="relative">
              <button onClick={() => setUserOpen(!userOpen)} className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-ink-100">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">
                  {initials(user.name)}
                </div>
                <div className="hidden text-left sm:block">
                  <p className="text-xs font-semibold text-ink-800 leading-tight">{user.name}</p>
                  <p className="text-[10px] uppercase tracking-wide text-ink-400">
                    {adminMode || (hasPlatformAccess && !activeOrg) ? 'Platform admin' : role}
                  </p>
                </div>
                <ChevronDown size={14} className="text-ink-400 hidden sm:block" />
              </button>
              {userOpen ? (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setUserOpen(false)} />
                  <div className="absolute right-0 top-full z-20 mt-1 w-60 rounded-lg border border-ink-200 bg-white p-1.5 shadow-pop">
                    <div className="border-b border-ink-100 px-2.5 py-2">
                      <p className="text-sm font-semibold text-ink-800">{user.name}</p>
                      <p className="text-xs text-ink-500">{user.email}</p>
                      {user.title ? <p className="mt-0.5 text-[11px] text-ink-400">{user.title}</p> : null}
                    </div>
                    <Link href="/settings" onClick={() => setUserOpen(false)} className="mt-1 flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-ink-700 hover:bg-ink-50">
                      <Settings size={14} /> Workspace settings
                    </Link>
                    <button
                      onClick={() => { setUserOpen(false); window.dispatchEvent(new Event('bfo:open-help')); }}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm text-ink-700 hover:bg-ink-50"
                    >
                      <Keyboard size={14} /> Keyboard shortcuts
                    </button>
                    <Link href="/console" onClick={() => setUserOpen(false)} className="flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-ink-700 hover:bg-ink-50">
                      <Briefcase size={14} /> Professional console
                    </Link>
                    <button onClick={logout} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm text-rose-600 hover:bg-rose-50">
                      <LogOut size={14} /> Sign out
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </header>

        <SearchPalette />
        <ShortcutsManager />

        {adminMode ? null : <TrialBanner trialEndsAt={trialEndsAt} orgStatus={orgStatus} />}

        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6">{children}</main>

        <footer className="mx-auto w-full max-w-[1400px] px-4 pb-8 pt-2 text-center text-[11px] text-ink-400 no-print sm:px-6">
          {adminMode
            ? 'BFO Platform administration · DAVAN TECHNOLOGIES · support@gensolutions.in'
            : 'Business Finance OS · DAVAN TECHNOLOGIES · Smart billing · GST · Double-entry accounting · Professional services'}
        </footer>
      </div>
    </div>
  );
}

export const ShellIcons = {
  FileText, BookOpenCheck, UserRound,
};
