import Link from 'next/link';
import type { ReactNode } from 'react';
import { SignetLogo } from '$lib/components/SignetLogo';
import { DocsSidebar, MobileDocsNav } from './DocsSidebar';
import { chapters } from './guides';
import { Search } from './Tools';

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh font-sans [--color-primary:var(--color-blue-700)] [--color-text-muted:var(--color-zinc-600)] [--color-text:var(--color-zinc-900)] [--font-heading:landing-manrope,system-ui,sans-serif] [--font-mono:landing-jetbrains-mono,monospace] [--font-sans:landing-inter,system-ui,sans-serif] [&_:focus-visible]:outline-blue-600">
      <header className="sticky top-0 z-20 border-b border-zinc-200 bg-white">
        <div className="mx-auto flex h-17 max-w-[90rem] items-center justify-between gap-3 px-5 sm:px-8">
          <div className="flex items-center gap-3">
            <Link href="/" aria-label="Signet home">
              <SignetLogo variant="dark" height={20} />
            </Link>
            <Link href="/docs" className="border-l border-zinc-200 pl-3 text-sm font-semibold">
              Docs
            </Link>
          </div>
          <Search />
          <Link
            href="/control"
            className="hidden rounded-lg bg-control-button px-4 py-2 text-[13px] font-medium text-white hover:bg-control-button-hover hover:text-white md:block"
          >
            Control Plane ↗
          </Link>
        </div>
      </header>
      <div className="mx-auto grid max-w-[90rem] items-start gap-x-12 px-5 sm:px-8 lg:grid-cols-[13rem_minmax(0,1fr)] xl:grid-cols-[14rem_minmax(0,1fr)_12rem] 2xl:gap-x-16">
        <aside className="sticky top-17 hidden max-h-[calc(100dvh-4.25rem)] overflow-y-auto border-r border-zinc-200 py-10 pr-6 lg:block">
          <DocsSidebar chapters={chapters} />
        </aside>
        <MobileDocsNav chapters={chapters} />
        {children}
      </div>
    </div>
  );
}
