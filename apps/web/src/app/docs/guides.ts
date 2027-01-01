import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const chapters = [
  { group: 'Get started', slug: 'intro', label: 'Overview' },
  { group: 'Get started', slug: 'setup', label: 'Quickstart' },
  { group: 'Get started', slug: 'control', label: 'Control dashboard' },
  { group: 'Integration', slug: 'hosted', label: 'Hosted login & SSO' },
  { group: 'Integration', slug: 'social', label: 'Google & GitHub' },
  { group: 'Integration', slug: 'sdks', label: 'SDKs & frameworks' },
  { group: 'Integration', slug: 'client', label: 'Client authentication' },
  { group: 'Integration', slug: 'backend', label: 'Backend & webhooks' },
  { group: 'Integration', slug: 'classic', label: 'Classic accounts' },
  { group: 'Reference', slug: 'api', label: 'HTTP API' },
  { group: 'Reference', slug: 'operations', label: 'Configuration & ops' },
  { group: 'Reference', slug: 'troubleshooting', label: 'Troubleshooting' }
].map((chapter) => ({
  ...chapter,
  href: chapter.slug === 'intro' ? '/docs' : '/docs/' + chapter.slug
}));

export function anchor(title: string) {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function guide(chapter: (typeof chapters)[number]) {
  const markdown = readFileSync(
    join(process.cwd(), '../../docs/guides', chapter.slug + '.md'),
    'utf8'
  );
  const [header, ...sections] = markdown.split(/^## /m);
  const [title, ...intro] = header.slice(2).split('\n');
  return {
    title,
    intro: intro.join('\n').trim(),
    body: markdown.slice(header.length),
    headings: sections.map((section) => section.split('\n')[0])
  };
}

export function searchIndex() {
  return chapters.flatMap((chapter) => {
    const { title, intro, body } = guide(chapter);
    return [
      { label: chapter.label, title, href: chapter.href, text: intro },
      ...body
        .trim()
        .split(/^###? /m)
        .filter(Boolean)
        .map((section) => {
          const [heading, ...lines] = section.split('\n');
          return {
            label: chapter.label,
            title: heading,
            href: chapter.href + '#' + anchor(heading),
            text: lines.join(' ').replace(/[`*|]/g, '').replace(/\s+/g, ' ').trim()
          };
        })
    ];
  });
}
