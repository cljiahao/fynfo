import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../../src/app/dashboard');
const HOME_PAGE = '(overview)/page.tsx';

const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

const pages = readdirSync(ROOT, { recursive: true, encoding: 'utf8' })
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => file.endsWith('page.tsx'));

/** Redirect-only pages close no JSX tag, so nothing of theirs can hydrate. */
const rendered = pages.filter((file) => /<\/|\/>/.test(read(file)));

describe('dashboard pages signal that they hydrated', () => {
  it('finds both the rendering pages and the redirects', () => {
    expect(rendered).toContain('spending/page.tsx');
    expect(rendered).toContain('admin/ocr-dump/page.tsx');
    expect(rendered).not.toContain('investments/page.tsx');
  });

  it.each(rendered.filter((file) => file !== HOME_PAGE))('%s', (file) => {
    const source = read(file);
    expect(source).toContain('<HydrationReady />');
    // Outside the view's boundary the signal would fire before the view hydrates.
    if (source.includes('</Suspense>'))
      expect(source.indexOf('<HydrationReady />')).toBeLessThan(
        source.indexOf('</Suspense>')
      );
  });

  it('covers Home through its prefetch boundary', () => {
    expect(read(HOME_PAGE)).toContain('<OverviewPrefetch>');
    expect(
      readFileSync(
        path.resolve(
          ROOT,
          '../../features/overview/components/overview-prefetch.tsx'
        ),
        'utf8'
      )
    ).toContain('<HydrationReady />');
  });
});
