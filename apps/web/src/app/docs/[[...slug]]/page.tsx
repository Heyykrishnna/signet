import { compiler } from 'markdown-to-jsx/react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { anchor, chapters, guide } from '../guides';
import { CodeBlock } from '../Tools';

type Props = { params: Promise<{ slug?: string[] }> };
async function resolve({ params }: Props) {
  const { slug } = await params;
  const chapter = chapters.find(
    (item) => item.href === (slug ? '/docs/' + slug.join('/') : '/docs')
  );
  if (!chapter) notFound();
  return chapter;
}

export async function generateMetadata(props: Props) {
  const chapter = await resolve(props);
  return { title: chapter.label + ' · Documentation' };
}

function Table({ children }: { children: ReactNode }) {
  return (
    <div className="my-6 overflow-x-auto rounded-xl border border-zinc-200">
      <table className="w-full min-w-md text-left text-sm leading-6 [&_td]:border-t [&_td]:border-zinc-200 [&_td]:px-4 [&_td]:py-3 [&_td]:align-top [&_th]:bg-zinc-50 [&_th]:px-4 [&_th]:py-3 [&_th]:font-semibold [&_th]:text-zinc-900">
        {children}
      </table>
    </div>
  );
}

function render(text: string) {
  return compiler(text, {
    disableParsingRawHTML: true,
    slugify: anchor,
    forceBlock: true,
    overrides: {
      table: { component: Table },
      pre: { component: CodeBlock },
      h2: {
        props: {
          className:
            'mt-12 mb-4 scroll-mt-24 border-t border-zinc-200 pt-8 font-heading text-2xl font-bold tracking-tight text-zinc-950'
        }
      },
      h3: {
        props: {
          className: 'mb-3 mt-8 scroll-mt-24 text-lg font-semibold tracking-tight text-zinc-900'
        }
      },
      p: { props: { className: 'my-4 text-inherit' } },
      a: {
        props: {
          className:
            'font-medium text-blue-700 underline decoration-blue-200 underline-offset-4 hover:decoration-blue-700'
        }
      },
      ul: { props: { className: 'my-4 list-disc space-y-2 pl-5 marker:text-zinc-400' } },
      ol: {
        props: {
          className: 'my-4 list-decimal space-y-3 pl-6 marker:font-semibold marker:text-blue-700'
        }
      },
      blockquote: {
        props: {
          className: 'my-5 border-l-2 border-blue-200 pl-4 text-zinc-600 italic'
        }
      },
      hr: { props: { className: 'my-8 border-zinc-200' } },
      strong: { props: { className: 'font-semibold text-zinc-900' } }
    }
  });
}

const shortcuts = [
  [
    'setup',
    'Start locally',
    'Run Signet and register your first app.',
    'M13 2 4 14h7l-1 8 10-13h-8z'
  ],
  [
    'hosted',
    'Add sign-in',
    'Connect your callback and handle SSO.',
    'M14 3h6v18h-6M3 12h13m-5-5 5 5-5 5'
  ],
  [
    'sdks',
    'Choose an SDK',
    'Wire up React, Next.js or Svelte.',
    'm7 7-5 5 5 5m10-10 5 5-5 5m-3-14-4 18'
  ],
  [
    'backend',
    'Connect a server',
    'Verify sessions and sync user events.',
    'M3 3h18v7H3zm0 11h18v7H3zM6 6.5h2m-2 11h2'
  ]
];

export default async function Documentation(props: Props) {
  const chapter = await resolve(props);
  const { title, intro, body, headings } = guide(chapter);
  const position = chapters.indexOf(chapter);
  return (
    <>
      <main className="mx-auto w-full max-w-3xl min-w-0 pt-9 pb-20 wrap-anywhere lg:pt-12">
        <div className="mb-3 text-sm font-medium text-blue-700">{chapter.group}</div>
        <h1 className="font-heading text-4xl leading-tight font-bold tracking-tight text-zinc-950 sm:text-[2.65rem]">
          {title}
        </h1>
        <div className="text-lg leading-8 text-zinc-600">{render(intro)}</div>
        {position === 0 && (
          <div className="mt-8 grid gap-3 sm:grid-cols-2">
            {shortcuts.map(([slug, name, description, path]) => (
              <Link
                key={slug}
                href={'/docs/' + slug}
                className="group rounded-2xl border border-zinc-200 p-5 shadow-xs transition-colors hover:border-blue-300 hover:bg-blue-50/30"
              >
                <div className="mb-4 flex items-center justify-between">
                  <svg
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="size-10 rounded-xl bg-blue-50 p-2.5 text-blue-700"
                  >
                    <path d={path} />
                  </svg>
                  <span aria-hidden="true" className="text-zinc-400 group-hover:text-blue-700">
                    →
                  </span>
                </div>
                <strong className="font-semibold">{name}</strong>
                <span className="mt-1 block text-sm leading-6 text-zinc-600">{description}</span>
              </Link>
            ))}
          </div>
        )}
        <article className="text-[15px] leading-7 text-zinc-700 [&_:not(pre)>code]:rounded [&_:not(pre)>code]:bg-zinc-100 [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:text-zinc-900">
          {render(body)}
        </article>
        <nav
          aria-label="Adjacent chapters"
          className="mt-12 flex justify-between gap-4 border-t border-zinc-200 pt-6 text-sm font-medium"
        >
          {[chapters[position - 1], chapters[position + 1]].map(
            (item, i) =>
              item && (
                <Link
                  key={item.href}
                  href={item.href}
                  className={i ? 'ml-auto text-right' : 'text-left'}
                >
                  <span className="mb-1 block text-xs text-zinc-500">
                    {i ? 'Next →' : '← Previous'}
                  </span>
                  {item.label}
                </Link>
              )
          )}
        </nav>
      </main>
      <nav
        aria-label="On this page"
        className="sticky top-17 hidden max-h-[calc(100dvh-4.25rem)] overflow-y-auto py-12 xl:block"
      >
        <div className="mb-4 text-[13px] font-semibold">On this page</div>
        {headings.map((heading) => (
          <a
            key={heading}
            href={'#' + anchor(heading)}
            className="block border-l border-zinc-200 py-1.5 pl-4 text-[13px] leading-5 text-zinc-600 hover:border-blue-600 hover:text-blue-700"
          >
            {heading}
          </a>
        ))}
      </nav>
    </>
  );
}
