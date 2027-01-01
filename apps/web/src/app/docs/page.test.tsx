import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { DocsSidebar } from './DocsSidebar';
import { anchor, chapters, guide, searchIndex } from './guides';
import DocsLayout from './layout';
import Documentation from './[[...slug]]/page';

let mockPathname = '/docs';
vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  notFound: () => {
    throw new Error('NOT_FOUND');
  }
}));

beforeEach(() => {
  mockPathname = '/docs';
});

it('loads every configured documentation chapter and search index entry', () => {
  expect(chapters).toHaveLength(12);
  const validHrefs = new Set(chapters.map((chapter) => chapter.href));

  for (const chapter of chapters) {
    const loaded = guide(chapter);
    expect(loaded.title.trim().length).toBeGreaterThan(0);
    expect(loaded.intro.trim().length).toBeGreaterThan(0);
    expect(loaded.headings.length).toBeGreaterThan(0);
    for (const heading of loaded.headings) {
      expect(anchor(heading).length).toBeGreaterThan(0);
    }
  }

  const entries = searchIndex();
  expect(entries.length).toBeGreaterThan(chapters.length);
  for (const entry of entries) {
    const base = entry.href.split('#')[0];
    expect(validHrefs.has(base)).toBe(true);
    expect(entry.title.trim().length).toBeGreaterThan(0);
  }
});

it('renders the docs layout, overview page, and chapter pages cleanly', async () => {
  const overview = await Documentation({ params: Promise.resolve({}) });
  const { unmount } = render(<DocsLayout>{overview}</DocsLayout>);
  expect(screen.getByRole('heading', { level: 1, name: 'Signet documentation' })).toBeVisible();
  expect(screen.getByRole('link', { name: /Start locally/ })).toHaveAttribute(
    'href',
    '/docs/setup'
  );
  expect(screen.getAllByTestId('docs-sidebar-slider').length).toBeGreaterThan(0);
  unmount();

  mockPathname = '/docs/hosted';
  const hosted = await Documentation({ params: Promise.resolve({ slug: ['hosted'] }) });
  render(<DocsLayout>{hosted}</DocsLayout>);
  expect(screen.getByRole('heading', { level: 1, name: 'Hosted login & SSO' })).toBeVisible();
  expect(
    screen.getByRole('navigation', { name: 'On this page' }).querySelectorAll('a').length
  ).toBeGreaterThan(0);
});

it('tracks active chapter with the spring slider and responds to navigation', () => {
  const onNavigate = vi.fn();
  const { rerender } = render(<DocsSidebar chapters={chapters} onNavigate={onNavigate} />);

  const overviewLink = screen.getByRole('link', { name: 'Overview' });
  const hostedLink = screen.getByRole('link', { name: 'Hosted login & SSO' });
  expect(overviewLink).toHaveAttribute('aria-current', 'page');
  expect(hostedLink).not.toHaveAttribute('aria-current');

  fireEvent.click(hostedLink);
  expect(onNavigate).toHaveBeenCalledTimes(1);
  expect(hostedLink).toHaveAttribute('aria-current', 'page');

  mockPathname = '/docs/hosted';
  rerender(<DocsSidebar chapters={chapters} onNavigate={onNavigate} />);
  expect(hostedLink).toHaveAttribute('aria-current', 'page');
});
