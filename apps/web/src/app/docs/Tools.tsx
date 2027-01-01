'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { searchIndex } from './guides';

export function CodeBlock({ children }: { children: ReactNode }) {
  const pre = useRef<HTMLPreElement>(null);
  const [label, setLabel] = useState('Copy');
  useEffect(() => {
    if (label === 'Copy') return;
    const timer = setTimeout(() => setLabel('Copy'), 1800);
    return () => clearTimeout(timer);
  }, [label]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(pre.current?.textContent ?? '');
      setLabel('Copied');
    } catch {
      setLabel('Select code to copy');
    }
  }
  return (
    <div className="my-5 overflow-hidden rounded-xl bg-zinc-950 text-zinc-100">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-1 text-xs text-zinc-400">
        <span aria-hidden="true" className="font-mono">
          &gt;_
        </span>
        <button
          type="button"
          aria-live="polite"
          onClick={copy}
          className="min-h-9 cursor-pointer px-1 text-zinc-300 hover:text-white"
        >
          {label}
        </button>
      </div>
      <pre
        ref={pre}
        tabIndex={0}
        className="overflow-x-auto p-5 text-[13px] leading-6 [&_code]:text-inherit"
      >
        {children}
      </pre>
    </div>
  );
}

export function Search() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState<ReturnType<typeof searchIndex>>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        dialog.current?.showModal();
      }
    }
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, []);
  async function load() {
    if (index.length || !dialog.current?.open) return;
    setError(false);
    try {
      const res = await fetch('/docs/search-index');
      if (!res.ok) throw Error();
      setIndex(await res.json());
    } catch {
      setError(true);
    }
  }
  const words = query.trim().toLowerCase().split(/\s+/);
  const results = index
    .filter((row) =>
      words.every((term) =>
        (row.title + ' ' + row.label + ' ' + row.text).toLowerCase().includes(term)
      )
    )
    .sort(
      (a, b) =>
        Number(b.title.toLowerCase().includes(words[0])) -
        Number(a.title.toLowerCase().includes(words[0]))
    )
    .slice(0, 30);
  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-600 transition-colors hover:bg-zinc-100 sm:w-72 lg:w-96"
      >
        <svg
          aria-hidden="true"
          className="size-4"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
        >
          <circle cx="8" cy="8" r="6" />
          <path d="m12 12 6 6" />
        </svg>
        <span>
          Search<span className="hidden sm:inline"> documentation</span>
        </span>
        <kbd className="ml-auto hidden rounded border border-zinc-200 bg-white px-1.5 text-xs sm:inline">
          ⌘ K
        </kbd>
      </button>
      <dialog
        ref={dialog}
        aria-label="Search documentation"
        onToggle={load}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current?.close();
        }}
        className="fixed inset-x-0 top-[10dvh] mx-auto w-[min(92vw,40rem)] rounded-2xl bg-white p-0 text-zinc-900 shadow-xl backdrop:bg-zinc-950/35"
      >
        <div className="flex gap-3 border-b border-zinc-200 p-4">
          <input
            aria-label="Search guides and endpoints"
            className="min-w-0 flex-1 bg-white text-base text-zinc-900"
            placeholder="Search guides and endpoints…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            className="cursor-pointer text-sm text-zinc-600"
            onClick={() => dialog.current?.close()}
          >
            Close
          </button>
        </div>
        <div className="max-h-[62dvh] overflow-y-auto overscroll-contain p-2">
          {results.map((row) => (
            <a
              key={row.href}
              href={row.href}
              onClick={() => dialog.current?.close()}
              className="block rounded-lg px-3 py-2 text-sm wrap-anywhere hover:bg-blue-50 focus-visible:bg-blue-50"
            >
              <span className="block text-xs text-blue-700">{row.label}</span>
              <strong>{row.title}</strong>
              <span className="line-clamp-1 text-zinc-600">{row.text}</span>
            </a>
          ))}
          {!results.length && (
            <p className="p-4" role="status">
              {error
                ? 'Search unavailable. Close and reopen to retry.'
                : index.length
                  ? 'No matches. Try a shorter phrase or endpoint.'
                  : 'Loading guides…'}
            </p>
          )}
        </div>
      </dialog>
    </>
  );
}
