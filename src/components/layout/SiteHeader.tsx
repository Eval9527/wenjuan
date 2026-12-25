'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export type SiteHeaderActive = 'home' | 'surveys' | 'showcase' | 'none';

function shouldHideHeader(pathname: string | null) {
  if (!pathname) return false;
  return pathname.startsWith('/editor/') || pathname.startsWith('/f/') || pathname === '/new';
}

function resolveActiveNav(pathname: string | null, explicit?: SiteHeaderActive): SiteHeaderActive {
  if (explicit) return explicit;
  if (!pathname) return 'none';
  if (pathname === '/') return 'home';
  if (pathname.startsWith('/surveys')) return 'surveys';
  if (pathname.startsWith('/showcase')) return 'showcase';
  return 'none';
}

export function SiteHeader({ active }: { active?: SiteHeaderActive } = {}) {
  const pathname = usePathname();

  if (shouldHideHeader(pathname)) {
    return null;
  }

  const resolvedActive = resolveActiveNav(pathname, active);
  const navItems: Array<{ key: SiteHeaderActive; href: string; label: string }> = [
    { key: 'surveys', href: '/surveys', label: '问卷中心' },
    { key: 'showcase', href: '/showcase', label: '功能展示' }
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-[#f5f4f0]/88 backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-[1120px] items-center justify-between gap-4 px-4 md:px-8">
        <Link
          className="inline-flex items-center gap-2.5 text-[15px] font-semibold tracking-tight text-[#161615]"
          href="/"
        >
          <span
            aria-hidden="true"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#161615] text-white shadow-[0_1px_2px_rgba(0,0,0,0.16)]"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
              <rect x="4" y="4" width="16" height="16" rx="3.5" stroke="currentColor" strokeWidth="2" />
              <line x1="8" y1="9.5" x2="16" y2="9.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <line x1="8" y1="14.5" x2="12.5" y2="14.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <circle cx="15.8" cy="14.5" r="1.6" fill="#818cf8" />
            </svg>
          </span>
          <span>Wenjuan</span>
        </Link>

        <nav aria-label="主导航" className="flex items-center gap-1 sm:gap-1.5">
          {navItems.map((item) => {
            const isCurrent = item.key === resolvedActive;
            return (
              <Link
                aria-current={isCurrent ? 'page' : undefined}
                className={[
                  'rounded-lg px-3 py-1.5 text-[13.5px] font-medium transition-colors',
                  isCurrent
                    ? 'bg-black/[0.06] text-[#161615]'
                    : 'text-[#6e6d68] hover:bg-black/[0.04] hover:text-[#161615]'
                ].join(' ')}
                href={item.href}
                key={item.key}
              >
                {item.label}
              </Link>
            );
          })}
          <Link
            className="ml-1.5 inline-flex h-8 items-center justify-center rounded-lg bg-[#161615] px-3.5 text-[13px] font-medium text-white shadow-[0_1px_2px_rgba(0,0,0,0.12)] transition-colors hover:bg-[#2a2a27]"
            href="/new"
            prefetch={false}
          >
            新建空白
          </Link>
        </nav>
      </div>
    </header>
  );
}
