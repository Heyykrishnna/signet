'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface DocsChapterItem {
  group: string;
  slug: string;
  label: string;
  href: string;
}

const SPRING_STIFFNESS = 460;
const SPRING_DAMPING = 32;
const SPRING_MASS = 1;
const SETTLE_POS_EPSILON = 0.08;
const SETTLE_VEL_EPSILON = 0.2;

interface SpringRect {
  y: number;
  h: number;
  x: number;
  w: number;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function DocsSidebar({
  chapters,
  onNavigate
}: {
  chapters: readonly DocsChapterItem[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname() ?? '/docs';
  const [pending, setPending] = useState<{ from: string; to: string } | null>(null);
  const [hoveredHref, setHoveredHref] = useState<string | null>(null);

  const navRef = useRef<HTMLElement>(null);
  const activePillRef = useRef<HTMLSpanElement>(null);
  const hoverPillRef = useRef<HTMLSpanElement>(null);
  const linkRefs = useRef(new Map<string, HTMLAnchorElement>());

  const initializedRef = useRef(false);
  const currentRef = useRef<SpringRect>({ y: 0, h: 0, x: 0, w: 0 });
  const targetRef = useRef<SpringRect>({ y: 0, h: 0, x: 0, w: 0 });
  const velocityRef = useRef({ y: 0, h: 0 });
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef(0);

  const activeHref = pending && pending.from === pathname ? pending.to : pathname;

  const groups = Array.from(new Set(chapters.map((chapter) => chapter.group)));

  const measureLink = useCallback((href: string): SpringRect | null => {
    const container = navRef.current;
    const target = linkRefs.current.get(href);
    if (!container || !target) return null;
    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    if (containerRect.width === 0 && target.offsetHeight === 0) {
      return null;
    }
    if (target.offsetHeight > 0 || target.offsetWidth > 0) {
      return {
        y: target.offsetTop,
        h: target.offsetHeight,
        x: target.offsetLeft,
        w: target.offsetWidth
      };
    }
    return {
      y: targetRect.top - containerRect.top + container.scrollTop,
      h: targetRect.height,
      x: targetRect.left - containerRect.left,
      w: targetRect.width
    };
  }, []);

  const applyActiveRect = useCallback((rect: SpringRect) => {
    const pill = activePillRef.current;
    if (!pill) return;
    pill.style.width = `${rect.w.toFixed(2)}px`;
    pill.style.height = `${rect.h.toFixed(2)}px`;
    pill.style.transform = `translate3d(${rect.x.toFixed(2)}px, ${rect.y.toFixed(2)}px, 0)`;
    pill.style.opacity = rect.h > 0 ? '1' : '0';
  }, []);

  const stopSpring = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    lastFrameRef.current = 0;
  }, []);

  const startSpring = useCallback(() => {
    const target = targetRef.current;
    if (prefersReducedMotion() || !initializedRef.current) {
      stopSpring();
      currentRef.current = { ...target };
      velocityRef.current = { y: 0, h: 0 };
      applyActiveRect(currentRef.current);
      initializedRef.current = target.h > 0;
      return;
    }

    if (rafRef.current !== null) return;

    const tick = (now: number) => {
      const rawDt = lastFrameRef.current ? (now - lastFrameRef.current) / 1000 : 1 / 60;
      lastFrameRef.current = now;
      const dtTotal = Math.min(Math.max(rawDt, 0.001), 0.032);
      const subSteps = Math.max(1, Math.ceil(dtTotal / 0.008));
      const dt = dtTotal / subSteps;

      const cur = currentRef.current;
      const tgt = targetRef.current;
      const vel = velocityRef.current;

      for (let i = 0; i < subSteps; i++) {
        const forceY = -SPRING_STIFFNESS * (cur.y - tgt.y) - SPRING_DAMPING * vel.y;
        const forceH = -SPRING_STIFFNESS * (cur.h - tgt.h) - SPRING_DAMPING * vel.h;
        vel.y += (forceY / SPRING_MASS) * dt;
        vel.h += (forceH / SPRING_MASS) * dt;
        cur.y += vel.y * dt;
        cur.h += vel.h * dt;
      }

      cur.x = tgt.x;
      cur.w = tgt.w;
      applyActiveRect(cur);

      const settledY =
        Math.abs(tgt.y - cur.y) < SETTLE_POS_EPSILON && Math.abs(vel.y) < SETTLE_VEL_EPSILON;
      const settledH =
        Math.abs(tgt.h - cur.h) < SETTLE_POS_EPSILON && Math.abs(vel.h) < SETTLE_VEL_EPSILON;

      if (settledY && settledH) {
        currentRef.current = { ...tgt };
        velocityRef.current = { y: 0, h: 0 };
        applyActiveRect(tgt);
        stopSpring();
        return;
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    lastFrameRef.current = performance.now();
    rafRef.current = requestAnimationFrame(tick);
  }, [applyActiveRect, stopSpring]);

  useLayoutEffect(() => {
    const syncTarget = (snap: boolean) => {
      const rect = measureLink(activeHref);
      if (!rect) return;
      targetRef.current = rect;
      if (snap || !initializedRef.current) {
        stopSpring();
        currentRef.current = { ...rect };
        velocityRef.current = { y: 0, h: 0 };
        applyActiveRect(rect);
        initializedRef.current = rect.h > 0;
      } else {
        startSpring();
      }
    };

    syncTarget(false);

    const container = navRef.current;
    const item = linkRefs.current.get(activeHref);
    if (!container || !item || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => syncTarget(true));
    observer.observe(container);
    observer.observe(item);
    return () => observer.disconnect();
  }, [activeHref, applyActiveRect, measureLink, startSpring, stopSpring]);

  useEffect(() => stopSpring, [stopSpring]);

  useLayoutEffect(() => {
    const hoverPill = hoverPillRef.current;
    if (!hoverPill) return;
    if (!hoveredHref || hoveredHref === activeHref) {
      hoverPill.style.opacity = '0';
      return;
    }
    const rect = measureLink(hoveredHref);
    if (!rect) {
      hoverPill.style.opacity = '0';
      return;
    }
    hoverPill.style.width = `${rect.w.toFixed(2)}px`;
    hoverPill.style.height = `${rect.h.toFixed(2)}px`;
    hoverPill.style.transform = `translate3d(${rect.x.toFixed(2)}px, ${rect.y.toFixed(2)}px, 0)`;
    hoverPill.style.opacity = '1';
  }, [hoveredHref, activeHref, measureLink]);

  return (
    <nav
      ref={navRef}
      aria-label="Documentation chapters"
      onPointerLeave={() => setHoveredHref(null)}
      className="relative isolate space-y-7"
    >
      <span
        ref={hoverPillRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 -z-20 rounded-lg bg-zinc-100/80 opacity-0 transition-[transform,width,height,opacity] duration-180 ease-out motion-reduce:transition-none"
      />
      <span
        ref={activePillRef}
        aria-hidden="true"
        data-testid="docs-sidebar-slider"
        className="pointer-events-none absolute top-0 left-0 -z-10 flex items-center rounded-lg bg-blue-50 opacity-0 shadow-[0_1px_2px_rgb(37_99_235/0.07)] ring-1 ring-blue-600/15"
      >
        <span className="ml-1 h-4 w-[3px] rounded-full bg-blue-600" />
      </span>
      {groups.map((group) => (
        <div key={group} className="space-y-0.5">
          <div className="mb-2 px-3 text-[13px] font-semibold text-zinc-950">{group}</div>
          {chapters
            .filter((chapter) => chapter.group === group)
            .map((item) => {
              const isActive = item.href === activeHref;
              return (
                <Link
                  key={item.href}
                  ref={(node) => {
                    if (node) linkRefs.current.set(item.href, node);
                    else linkRefs.current.delete(item.href);
                  }}
                  prefetch={false}
                  href={item.href}
                  aria-current={isActive ? 'page' : undefined}
                  onPointerEnter={(event) => {
                    if (event.pointerType === 'mouse') {
                      setHoveredHref(item.href);
                    }
                  }}
                  onClick={() => {
                    if (item.href !== pathname) {
                      setPending({ from: pathname, to: item.href });
                    }
                    onNavigate?.();
                  }}
                  className={`relative block rounded-lg py-2 pr-3 pl-4 text-sm transition-transform duration-150 ease-out active:scale-[0.985] ${
                    isActive ? 'font-medium text-blue-700' : 'text-zinc-600 hover:text-zinc-950'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
        </div>
      ))}
    </nav>
  );
}

export function MobileDocsNav({ chapters }: { chapters: readonly DocsChapterItem[] }) {
  const pathname = usePathname() ?? '/docs';
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const current = chapters.find((item) => item.href === pathname) ?? chapters[0];

  return (
    <details ref={detailsRef} className="border-b border-zinc-200 py-4 lg:hidden">
      <summary className="cursor-pointer text-sm font-medium text-zinc-900">
        Browse docs · {current?.label ?? 'Overview'}
      </summary>
      <div className="mt-5">
        <DocsSidebar
          chapters={chapters}
          onNavigate={() => {
            if (detailsRef.current) detailsRef.current.open = false;
          }}
        />
      </div>
    </details>
  );
}
