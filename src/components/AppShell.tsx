'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Bookmark,
  Briefcase,
  ChevronDown,
  Compass,
  HandHelping,
  MessageSquare,
  Package,
  Plane,
  PlusCircle,
  ShieldAlert,
  Truck,
  User,
  Wrench,
  Menu,
  X,
} from 'lucide-react';
import { hasAnyAdminAccess } from '@/lib/rbac';
import { useAuth } from './AuthProvider';

const POST_MENU_ITEMS = [
  { href: '/sell', label: 'Sell an item', desc: 'List a phone, car, property or good', icon: Package },
  { href: '/account/services', label: 'Offer a service', desc: 'Publish Rundjob services & rates', icon: Wrench },
  { href: '/post-job', label: 'Post a job', desc: 'Get quotes from verified pros', icon: Briefcase },
  { href: '/logistics', label: 'Request delivery', desc: 'Local, interstate and international shipping.', icon: Truck },
  { href: '/abroad', label: 'Request from abroad', desc: 'Get help buying items from the UK, USA or China.', icon: Plane },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, unreadAlerts, conversationCount, backend } = useAuth();
  const [postMenuOpen, setPostMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!postMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPostMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [postMenuOpen]);

  const isActive = (href: string) =>
    href === '/' ? pathname === '/' : pathname.startsWith(href);

  return (
    <div className="flex min-h-screen flex-col pb-20 lg:pb-0">
      {/* Desktop & Mobile Top Header */}
      <header className="sticky top-0 z-40 border-b border-surface-border bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3 lg:gap-5">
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

            <nav className="hidden items-center gap-0.5 lg:flex" aria-label="Main navigation">
              <Link
                href="/"
                className={`whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-semibold transition xl:text-sm ${
                  isActive('/')
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                }`}
              >
                Buy &amp; Sell
              </Link>
              <Link
                href="/services"
                className={`whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-semibold transition xl:text-sm ${
                  isActive('/services') || isActive('/providers')
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                }`}
              >
                Find a Professional
              </Link>
              <Link
                href="/post-job"
                className={`whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-semibold transition xl:text-sm ${
                  isActive('/post-job') || isActive('/jobs')
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                }`}
              >
                Post a Job
              </Link>
              <Link
                href="/requests"
                className={`whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-semibold transition xl:text-sm ${
                  isActive('/requests')
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                }`}
              >
                Buyer Requests
              </Link>
              <Link
                href="/saved"
                className={`relative whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-semibold transition xl:text-sm ${
                  isActive('/saved')
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                }`}
              >
                Saved
                {unreadAlerts > 0 && (
                  <span className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-500 px-1 text-[10px] font-bold text-white">
                    {unreadAlerts}
                  </span>
                )}
              </Link>
              <Link
                href="/inbox"
                className={`whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-semibold transition xl:text-sm ${
                  isActive('/inbox')
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                }`}
              >
                Inbox
                {conversationCount > 0 && (
                  <span className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-100 px-1 text-[10px] font-bold text-brand-800">
                    {conversationCount}
                  </span>
                )}
              </Link>
              <Link
                href="/abroad"
                className={`whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-semibold transition xl:text-sm ${
                  pathname.startsWith('/abroad')
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                }`}
              >
                Request from abroad
              </Link>
              {hasAnyAdminAccess(user?.role) && (
                <Link
                  href="/admin"
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-semibold transition xl:text-sm ${
                    pathname.startsWith('/admin')
                      ? 'bg-accent-50 text-accent-700'
                      : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                  }`}
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Admin
                </Link>
              )}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {backend === 'local-sandbox' && (
              <span
                title="Running against persistent local sandbox store; configure DATABASE_URL for production."
                className="hidden whitespace-nowrap rounded-full border border-surface-border bg-surface-muted px-2 py-1 text-[10px] font-medium text-ink-muted 2xl:inline-block"
              >
                Local Sandbox
              </span>
            )}

            <Link
              href="/services"
              className="hidden items-center gap-1 whitespace-nowrap rounded-xl border border-surface-border bg-white px-2.5 py-2 text-xs font-semibold text-ink hover:bg-surface-muted sm:inline-flex lg:hidden"
            >
              <Wrench className="h-3.5 w-3.5 text-brand-600" />
              Services
            </Link>

            {/* Primary Posting Dropdown Menu */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={postMenuOpen}
                aria-haspopup="menu"
                onClick={() => setPostMenuOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-accent-500 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-accent-600 sm:text-sm"
              >
                <PlusCircle className="h-4 w-4" />
                <span>Post</span>
                <ChevronDown className="h-3.5 w-3.5" />
              </button>

              {postMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setPostMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div
                    role="menu"
                    className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-surface-border bg-white p-2 shadow-xl"
                  >
                    {POST_MENU_ITEMS.map((item) => {
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          role="menuitem"
                          onClick={() => setPostMenuOpen(false)}
                          className="flex items-start gap-3 rounded-xl px-3 py-2.5 transition hover:bg-surface-muted"
                        >
                          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                            <Icon className="h-4 w-4" />
                          </span>
                          <div>
                            <p className="text-xs font-bold text-ink">{item.label}</p>
                            <p className="text-[11px] text-ink-muted">{item.desc}</p>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <Link
              href="/account"
              className="inline-flex items-center gap-2 rounded-xl border border-surface-border bg-white px-2.5 py-2 text-sm font-medium text-ink transition hover:bg-surface-muted"
            >
              {user?.avatarUrl ? (
                <span className="h-6 w-6 shrink-0 overflow-hidden rounded-full bg-brand-100 ring-1 ring-surface-border">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={user.avatarUrl}
                    alt={user.fullName}
                    className="h-full w-full object-cover"
                  />
                </span>
              ) : (
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                  {user ? user.fullName.charAt(0).toUpperCase() : <User className="h-3.5 w-3.5" />}
                </span>
              )}
              <span className="hidden max-w-[100px] truncate sm:inline">
                {user ? user.fullName.split(' ')[0] : 'Sign In'}
              </span>
            </Link>
            <button
              type="button"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
              onClick={() => {
                setMobileMenuOpen((v) => !v);
                setPostMenuOpen(false);
              }}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-surface-border bg-white text-ink transition hover:bg-surface-muted lg:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile menu"
            className="border-t border-surface-border bg-white px-4 py-3 lg:hidden"
          >
            <div className="mx-auto max-w-7xl space-y-1.5 text-sm">
              <Link
                href="/"
                onClick={() => setMobileMenuOpen(false)}
                className="block rounded-xl px-3 py-2 font-semibold text-ink hover:bg-surface-muted"
              >
                Buy &amp; Sell
              </Link>
              <Link
                href="/services"
                onClick={() => setMobileMenuOpen(false)}
                className="block rounded-xl px-3 py-2 font-semibold text-ink hover:bg-surface-muted"
              >
                Find a Professional
              </Link>
              <Link
                href="/post-job"
                onClick={() => setMobileMenuOpen(false)}
                className="block rounded-xl px-3 py-2 font-semibold text-ink hover:bg-surface-muted"
              >
                Post a Job
              </Link>
              <Link
                href="/abroad"
                onClick={() => setMobileMenuOpen(false)}
                className="block rounded-xl px-3 py-2 hover:bg-surface-muted"
              >
                <span className="block font-semibold text-ink">Request from abroad</span>
                <span className="block text-xs text-ink-muted">
                  Get help buying items from the UK, USA or China.
                </span>
              </Link>
              <Link
                href="/logistics"
                onClick={() => setMobileMenuOpen(false)}
                className="block rounded-xl px-3 py-2 hover:bg-surface-muted"
              >
                <span className="block font-semibold text-ink">Request delivery</span>
                <span className="block text-xs text-ink-muted">
                  Local, interstate and international shipping.
                </span>
              </Link>
              <Link
                href="/requests"
                onClick={() => setMobileMenuOpen(false)}
                className="block rounded-xl px-3 py-2 font-semibold text-ink hover:bg-surface-muted"
              >
                Buyer Requests
              </Link>
              {hasAnyAdminAccess(user?.role) && (
                <Link
                  href="/admin"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 rounded-xl bg-accent-50 px-3 py-2 font-semibold text-accent-800"
                >
                  <ShieldAlert className="h-4 w-4" />
                  Admin
                </Link>
              )}
            </div>
          </nav>
        )}
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6">{children}</main>

      {/* Desktop Footer */}
      <footer className="hidden border-t border-surface-border bg-white py-6 text-xs text-ink-muted lg:block">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6">
          <p>
            <strong className="font-semibold text-ink">Marketly Nigeria</strong> — Products, Rundjob
            Services &amp; Jobs, and Domestic Logistics. Prices in ₦.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/services" className="hover:text-ink">
              Find a Professional
            </Link>
            <Link href="/jobs" className="hover:text-ink">
              Open Jobs
            </Link>
            <Link href="/post-job" className="hover:text-ink">
              Post a Job
            </Link>
            <Link href="/logistics" className="hover:text-ink">
              Logistics
            </Link>
            <Link href="/requests" className="hover:text-ink">
              Buyer Requests
            </Link>
            <Link href="/account" className="hover:text-ink">
              Account &amp; Trust
            </Link>
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Navigation: Browse, Saved, Sell, Inbox, Account */}
      <nav
        aria-label="Mobile bottom navigation"
        className="fixed bottom-0 inset-x-0 z-50 border-t border-surface-border bg-white/95 backdrop-blur lg:hidden"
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
            <HandHelping className="h-5 w-5" />
            <span>Account</span>
          </Link>
        </div>
      </nav>
    </div>
  );
}
