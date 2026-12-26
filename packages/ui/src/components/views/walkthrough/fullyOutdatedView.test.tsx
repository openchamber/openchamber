import React from 'react';
import { describe, expect, test } from 'bun:test';
import { plugin } from 'bun';
import { renderToStaticMarkup } from 'react-dom/server';
import { TooltipProvider } from '@/components/ui/tooltip';
import { I18nProvider } from '@/lib/i18n';
import { walkthroughOutdatedI18n } from '@/lib/i18n/messages/walkthrough-outdated.i18n';
import { buildWalkthroughView } from '@/lib/walkthrough/model';
import type { WalkthroughHunk, WalkthroughResult } from '@/lib/walkthrough/types';
import { withFullyOutdated } from './fullyOutdatedView';
import { WalkthroughBanners } from './WalkthroughControls';
import { WalkthroughToc } from './WalkthroughToc';

plugin({
  name: 'walkthrough-worker-url',
  setup(build) {
    build.onLoad({ filter: /\?worker&url$/ }, () => ({ contents: 'export default "";', loader: 'js' }));
  },
});

const hunk = (id: string, path: string): WalkthroughHunk => ({
  id, path, fileKey: path, oldPath: null, status: 'modified', scope: 'all', header: '@@ -1,1 +1,1 @@',
  newStart: 1, added: 1, deleted: 1, patch: `diff --git a/${path} b/${path}\n@@ -1,1 +1,1 @@\n-old\n+new\n`,
});

const viewOf = (hunks: WalkthroughHunk[], reason: string | undefined) => {
  const result: WalkthroughResult = {
    source: { kind: 'working-tree', scope: 'all' },
    walkthrough: {
      title: 'T',
      focus: '',
      chapters: [{
        id: 'c1', title: 'Chapter', icon: 'wrench', blurb: '',
        stops: [
          { id: 's1', title: 'First', hunkIds: ['h1'], importance: 'normal', prose: 'One.' },
          { id: 's2', title: 'Second', hunkIds: ['h2', 'h3'], importance: 'normal', prose: 'Two.' },
        ],
      }],
    },
    hunks,
    hunkCount: hunks.length,
  };
  return withFullyOutdated(buildWalkthroughView(result), reason)!;
};

const wrap = (node: React.ReactNode) => renderToStaticMarkup(<I18nProvider><TooltipProvider>{node}</TooltipProvider></I18nProvider>);

const count = (text: string, part: string) => text.split(part).length - 1;

const banners = (view: ReturnType<typeof viewOf>, blocked: boolean) => wrap(
  <WalkthroughBanners
    view={view}
    review={{
      entry: { status: 'ready', stage: null, result: null, readiness: null, error: null },
      isGenerating: false,
      languageMissing: blocked,
      modelMissing: blocked,
      generateDisabled: blocked,
      handleGenerate: () => {},
      activeLanguage: 'en',
      shownLocale: 'en',
      activeModelId: 'model',
      regenerateBlocked: blocked ? { reason: 'empty-diff', model: undefined, directory: undefined, requiredChars: undefined, availableChars: undefined } : undefined,
      retry: async () => {},
      errorMessage: undefined,
    }}
  />,
);

const steps = async (view: ReturnType<typeof viewOf>) => {
  const { WalkthroughStream } = await import('./WalkthroughStream');
  return wrap(
    <WalkthroughStream
      view={view}
      activeStopId="s1"
      scrollToStopId={null}
      onActiveStopChange={() => {}}
      onScrollHandled={() => {}}
      renderSideBySide={false}
      wrapLines={false}
    />,
  );
};

const GONE = 'All of the code this step described has changed.';
const NO_CODE = 'None of the code for this step';

describe('a review whose code is gone', () => {
  test('one notice replaces every other banner and the warnings in the steps', async () => {
    const view = viewOf([], 'empty-diff');
    const top = banners(view, true);
    expect(count(top, 'data-slot="banner"')).toBe(1);
    expect(top).toContain('This review describes earlier changes');
    expect(top).toContain('Outdated steps: 2');

    const body = await steps(view);
    expect(body).toContain('One.');
    expect(body).not.toContain('error-warning');
    expect(body).not.toContain(GONE);
    expect(body).not.toContain(NO_CODE);
  });

  test('steps keep their own warnings while the scope still has other changes', async () => {
    const view = viewOf([hunk('new', 'other.ts')], undefined);
    expect(view.isFullyOutdated).toBeUndefined();
    expect(banners(view, false)).toContain('Regenerate');
    const body = await steps(view);
    expect(count(body, GONE)).toBe(2);
    expect(body).not.toContain(NO_CODE);
  });

  test('a review with some current code is never called fully outdated', () => {
    const view = viewOf([hunk('h2', 'b.ts')], 'empty-diff');
    expect(view.isFullyOutdated).toBeUndefined();
    expect(banners(view, false)).toContain('2');
  });

  test('every locale names the review and keeps the count', () => {
    for (const messages of Object.values(walkthroughOutdatedI18n)) {
      expect(messages['walkthrough.outdated.title']).not.toBe('');
      expect(messages['walkthrough.outdated.description']).toContain('{count}');
    }
  });

  test('the step list drops its stale marks only in that state', () => {
    const toc = (view: ReturnType<typeof viewOf>) => wrap(
      <WalkthroughToc view={view} activeStopId="s1" visitedStopIds={new Set()} onSelectStop={() => {}} width={200} />,
    );
    const marks = (view: ReturnType<typeof viewOf>) => count(toc(view), 'text-status-warning');
    expect(marks(viewOf([], 'empty-diff'))).toBe(0);
    expect(marks(viewOf([hunk('new', 'other.ts')], undefined))).toBeGreaterThan(0);
  });
});
