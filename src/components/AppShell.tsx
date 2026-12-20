'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Bookmark,
  Compass,
  HandHelping,
  MessageSquare,
  PlusCircle,
  ShieldAlert,
  User,
  Users,
} from 'lucide-react';
import { hasAnyAdminAccess, hasPermission } from '@/lib/rbac';
import { useAuth } from './AuthProvider';

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, unreadAlerts, conversationCount, backend } = useAuth();

  const isActive = (href: string) =>
    href === '/' ? pathname === '/' : pathname.startsWith(href);

  return (
    <div className="flex min-h-screen flex-col pb-20 md:pb-0">
      {/* Desktop & Mobile Top Header */}
      <header className="sticky top-0 z-40 border-b border-surface-border bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-4 lg:gap-6">
            <Link href="/" className="flex shrink-0 items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
                <span className="font-display text-lg font-bold leading-none">M</span>
              </span>
              <div className="flex flex-col">
                <span className="font-display text-xl font-bold tracking-tight text-ink">
                  Marketly
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-brand-600">
                  Nigeria
                </span>
              </div>
            </Link>

            <nav className="hidden items-center gap-1 md:flex" aria-label="Main navigation">
              <Link
                href="/"
                className={`whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-medium transition lg:px-3 ${
                  isActive('/')
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                }`}
              >
                Browse
              </Link>
              <Link
                href="/requests"
                className={`whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-medium transition lg:px-3 ${
                  isActive('/requests')
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                }`}
              >
                Buyer Requests
              </Link>
              <Link
                href="/saved"
                className={`relative whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-medium transition lg:px-3 ${
                  isActive('/saved')
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                }`}
              >
                Saved &amp; Alerts
                {unreadAlerts > 0 && (
                  <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-500 px-1.5 text-[11px] font-bold text-white">
                    {unreadAlerts}
                  </span>
                )}
              </Link>
              <Link
                href="/inbox"
                className={`whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-medium transition lg:px-3 ${
                  isActive('/inbox')
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                }`}
              >
                Inbox
                {conversationCount > 0 && (
                  <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-100 px-1.5 text-[11px] font-bold text-brand-800">
                    {conversationCount}
                  </span>
                )}
              </Link>
              {hasAnyAdminAccess(user?.role) && (
                <Link
                  href="/admin"
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-medium transition lg:px-3 ${
                    pathname === '/admin'
                      ? 'bg-accent-50 text-accent-700'
                      : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                  }`}
                >
                  <ShieldAlert className="h-4 w-4" />
                  Moderation
                </Link>
              )}
              {hasPermission(user?.role, 'admins.manage') && (
                <Link
                  href="/admin/administrators"
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-medium transition lg:px-3 ${
                    pathname.startsWith('/admin/administrators')
                      ? 'bg-brand-50 text-brand-700'
                      : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                  }`}
                >
                  <Users className="h-4 w-4" />
                  Admins
                </Link>
              )}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {backend === 'local-sandbox' && (
              <span
                title="Running against persistent local sandbox store; configure DATABASE_URL or Supabase env vars for production."
                className="hidden whitespace-nowrap rounded-full border border-surface-border bg-surface-muted px-2.5 py-1 text-[11px] font-medium text-ink-muted xl:inline-block"
              >
                Local Sandbox
              </span>
            )}

            <Link
              href="/requests"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-surface-border bg-white px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-muted md:hidden"
            >
              <HandHelping className="h-4 w-4 text-brand-600" />
              Requests
            </Link>

            <Link
              href="/sell"
              className="hidden items-center gap-1.5 whitespace-nowrap rounded-xl bg-accent-500 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-accent-600 md:inline-flex"
            >
              <PlusCircle className="h-4 w-4" />
              Post Listing
            </Link>

            <Link
              href="/account"
              className="inline-flex items-center gap-2 rounded-xl border border-surface-border bg-white px-3 py-2 text-sm font-medium text-ink transition hover:bg-surface-muted"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                {user ? user.fullName.charAt(0).toUpperCase() : <User className="h-3.5 w-3.5" />}
              </span>
              <span className="hidden max-w-[130px] truncate sm:inline">
                {user ? user.fullName.split(' ')[0] : 'Sign In'}
              </span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6">{children}</main>

      {/* Desktop Footer */}
      <footer className="hidden border-t border-surface-border bg-white py-6 text-xs text-ink-muted md:block">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6">
          <p>
            <strong className="font-semibold text-ink">Marketly Nigeria</strong> — Safe local
            buying &amp; selling. Prices in ₦. Inspect before paying; no online escrow or checkout.
          </p>
          <div className="flex items-center gap-4">
            <Link href="/requests" className="hover:text-ink">
              Buyer Requests
            </Link>
            <Link href="/sell" className="hover:text-ink">
              Sell an Item
            </Link>
            <Link href="/account" className="hover:text-ink">
              Verification &amp; Trust
            </Link>
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Navigation: Browse, Saved, Sell, Inbox, Account */}
      <nav
        aria-label="Mobile bottom navigation"
        className="fixed bottom-0 inset-x-0 z-50 border-t border-surface-border bg-white/95 backdrop-blur md:hidden"
      >
        <div className="grid grid-cols-5">
          <Link
            href="/"
            className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium ${
              isActive('/') ? 'text-brand-600' : 'text-ink-muted'
            }`}
          >
            <Compass className="h-5 w-5" />
            <span>Browse</span>
          </Link>

          <Link
            href="/saved"
            className={`relative flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium ${
              isActive('/saved') ? 'text-brand-600' : 'text-ink-muted'
            }`}
          >
            <Bookmark className="h-5 w-5" />
            <span>Saved</span>
            {unreadAlerts > 0 && (
              <span className="absolute right-4 top-1.5 h-2 w-2 rounded-full bg-accent-500" />
            )}
          </Link>

          <Link
            href="/sell"
            className="flex flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-semibold text-accent-600"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-500 text-white shadow-sm">
              <PlusCircle className="h-5 w-5" />
            </span>
            <span>Sell</span>
          </Link>

          <Link
            href="/inbox"
            className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium ${
              isActive('/inbox') ? 'text-brand-600' : 'text-ink-muted'
            }`}
          >
            <MessageSquare className="h-5 w-5" />
            <span>Inbox</span>
          </Link>

          <Link
            href="/account"
            className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium ${
              isActive('/account') ? 'text-brand-600' : 'text-ink-muted'
            }`}
          >
            <User className="h-5 w-5" />
            <span>Account</span>
          </Link>
        </div>
      </nav>
    </div>
  );
}
