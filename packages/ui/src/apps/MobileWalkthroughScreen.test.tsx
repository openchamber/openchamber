import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { plugin } from 'bun';
import { Window } from 'happy-dom';
import { diffCommentOriginFromTarget } from '@/lib/diffCommentOrigin';
import { buildWalkthroughFileFingerprints, reviewedFilesScopeKey } from '@/lib/reviewedFiles';
import type { WalkthroughHunk, WalkthroughResult, WalkthroughTarget } from '@/lib/walkthrough/types';

plugin({
  name: 'walkthrough-worker-url',
  setup(build) {
    build.onLoad({ filter: /\?worker&url$/ }, () => ({ contents: 'export default "";', loader: 'js' }));
  },
});

// Earlier versions of the Walkthrough named café.ts by git's text for it.
const saved = String.raw`caf\303\251.ts`;
const hunk: WalkthroughHunk = {
  id: `working:${saved}:1`,
  path: 'café.ts',
  fileKey: saved,
  legacyPath: saved,
  oldPath: null,
  status: 'modified',
  scope: 'working',
  header: '@@ -1,1 +1,1 @@',
  newStart: 1,
  added: 1,
  deleted: 1,
  patch: `diff --git "a/${saved}" "b/${saved}"\n@@ -1,1 +1,1 @@\n-old\n+new\n`,
};
const workingTree: WalkthroughTarget = { source: { kind: 'working-tree', scope: 'working' } };
const commit: WalkthroughTarget = { source: { kind: 'commit', hash: 'a'.repeat(40) } };
const result: WalkthroughResult = {
  source: workingTree.source,
  walkthrough: {
    title: 'Walkthrough',
    focus: 'Review focus',
    chapters: [{ id: 'c1', title: 'Chapter', icon: 'wrench', blurb: '', stops: [{ id: 's1', title: 'Step', hunkIds: [hunk.id], importance: 'normal', prose: 'Step prose.' }] }],
  },
  hunks: [hunk],
  hunkCount: 1,
  generatedAt: '2026-01-01T00:00:00.000Z',
};

const scenarios = ['reviewed mark', 'safe commit draft', 'colliding commit draft'] as const;

const assertSavedGitSpelling = async (scenario: (typeof scenarios)[number]) => {
  const target = scenario === 'reviewed mark' ? workingTree : commit;
  const literalKey = String.raw`caf\\303\\251.ts`;
  const literalHunk = { ...hunk, id: 'literal', path: saved, fileKey: literalKey, legacyPath: undefined, patch: hunk.patch.replaceAll(saved, literalKey) };
  const collision = scenario === 'colliding commit draft';
  const response = {
    ...result,
    source: target.source,
    hunks: collision ? [{ ...hunk, legacyPath: undefined }, literalHunk] : [hunk],
    hunkCount: collision ? 2 : 1,
    walkthrough: {
      ...result.walkthrough!,
      story: scenario === 'reviewed mark' ? 'Read [this change](#h1).' : undefined,
      references: scenario === 'reviewed mark' ? { h1: hunk.id } : undefined,
      chapters: result.walkthrough!.chapters.map((chapter) => ({
        ...chapter,
        stops: chapter.stops.map((stop) => ({ ...stop, hunkIds: collision ? [hunk.id, literalHunk.id] : [hunk.id] })),
      })),
    },
  };
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const noopObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  const globals = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    location: dom.location,
    localStorage: dom.localStorage,
    Element: dom.Element,
    Document: dom.Document,
    ShadowRoot: dom.ShadowRoot,
    HTMLElement: dom.HTMLElement,
    HTMLButtonElement: dom.HTMLButtonElement,
    HTMLDivElement: dom.HTMLDivElement,
    HTMLInputElement: dom.HTMLInputElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement,
    SVGElement: dom.SVGElement,
    Node: dom.Node,
    customElements: dom.customElements,
    CSSStyleSheet: dom.CSSStyleSheet,
    Event: dom.Event,
    InputEvent: dom.InputEvent,
    CustomEvent: dom.CustomEvent,
    KeyboardEvent: dom.KeyboardEvent,
    MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver,
    ResizeObserver: noopObserver,
    IntersectionObserver: noopObserver,
    Worker: class {
      postMessage() {}
      terminate() {}
      addEventListener() {}
      removeEventListener() {}
    },
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }

  const previousFetch = globalThis.fetch;
  let served: () => void = () => {};
  const walkthroughServed = new Promise<void>((resolve) => { served = resolve; });
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    if (new URL(String(input instanceof Request ? input.url : input), 'http://localhost').pathname !== '/api/walkthrough') return new Promise<Response>(() => {});
    served();
    return Response.json(response);
  }, previousFetch);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(host);

  try {
    const { OpenCode } = await import('@opencode/client');
    const { SyncProvider } = await import('@/sync/sync-context');
    const { I18nProvider } = await import('@/lib/i18n');
    const { TooltipProvider } = await import('@/components/ui/tooltip');
    const { useGitStore } = await import('@/stores/useGitStore');
    const { useReviewedFilesStore } = await import('@/stores/useReviewedFilesStore');
    const { diffDraftFileKey, useInlineCommentDraftStore } = await import('@/stores/useInlineCommentDraftStore');
    const { useInputStore } = await import('@/sync/input-store');
    const { MobileWalkthroughScreen } = await import('./MobileWalkthroughScreen');
    const scopeKey = reviewedFilesScopeKey(useGitStore.getState().runtimeKey, '/repo', { kind: 'working-tree', scope: 'working' });
    const draftTarget = { directory: '/repo', sessionKey: 'ses_walkthrough' };
    const drafts = useInlineCommentDraftStore.getState();
    if (scenario === 'reviewed mark') {
      const mainHunk = { ...hunk, path: saved, fileKey: undefined };
      useReviewedFilesStore.getState().markReviewed(scopeKey, saved, buildWalkthroughFileFingerprints([mainHunk]).get(saved)!);
    } else {
      useInputStore.setState({ composerAddress: { inline: draftTarget, attachments: null } });
      // The old phone and desktop Walkthroughs used this origin without a directory.
      const legacyDraft = {
        source: 'diff' as const, origin: diffCommentOriginFromTarget(commit), fileLabel: saved,
        startLine: 0, endLine: 0, code: '', language: '', text: 'Unsent comment on café.ts',
      };
      drafts.addDraft(draftTarget, legacyDraft);
      if (collision) {
        drafts.addDraft(draftTarget, { ...legacyDraft, startLine: 10, endLine: 10, code: 'new', text: 'Old inline comment' });
      }
    }
    const before = drafts.getDrafts(draftTarget);
    const sdk = OpenCode.make({ baseUrl: 'http://walkthrough.test', fetch: () => new Promise<Response>(() => undefined) });

    await act(async () => {
      root.render(
        <SyncProvider sdk={sdk} directory="/repo">
          <I18nProvider>
            <TooltipProvider>
              <MobileWalkthroughScreen directory="/repo" target={target} subtitle="" revision="" visible onBack={() => {}} />
            </TooltipProvider>
          </I18nProvider>
        </SyncProvider>,
      );
    });
    await act(async () => walkthroughServed);

    if (scenario === 'reviewed mark') {
      expect(host.textContent).toContain('Read this change.');
      expect(host.textContent).not.toContain('Step prose.');
      await act(async () => Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Code')!.click());
    }
    expect(host.textContent).toContain('café.ts');
    if (scenario === 'reviewed mark') {
      expect(host.textContent).toContain('1/1 reviewed');
      expect(Object.keys(useReviewedFilesStore.getState().scopes[scopeKey]?.files ?? {})).toEqual(['café.ts']);
    } else {
      const step = Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.includes('Step'));
      expect(step).toBeDefined();
      await act(async () => { step?.click(); });
      if (collision) {
        expect(host.textContent).not.toContain('Unsent comment on café.ts');
        expect(host.textContent).not.toContain('Old inline comment');
        const commentButtons = host.querySelectorAll<HTMLButtonElement>('[aria-label="Comment on the whole file"]');
        expect(commentButtons).toHaveLength(2);
        await act(async () => { commentButtons[1].click(); });
        const textarea = host.querySelector('textarea')!;
        const text = 'New comment on the literal file';
        await act(async () => {
          Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set?.call(textarea, text);
          textarea.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => { host.querySelector<HTMLButtonElement>('button[aria-label="Attach"]')!.click(); });
        expect(host.textContent).toContain(text);
        const after = drafts.getDrafts(draftTarget);
        expect(after.slice(0, 2)).toEqual(before);
        expect(after[2]).toMatchObject({ text, fileLabel: saved, diffFileKey: diffDraftFileKey('/repo', saved), origin: { directory: '/repo' } });
      } else {
        expect(host.textContent).toContain('Unsent comment on café.ts');
        expect(drafts.getDrafts(draftTarget)[0]).toMatchObject({ id: before[0].id, fileLabel: 'café.ts', origin: { directory: '/repo' } });
      }
    }
  } finally {
    await act(async () => {
      root.unmount();
    });
    const { useInputStore } = await import('@/sync/input-store');
    const { useInlineCommentDraftStore } = await import('@/stores/useInlineCommentDraftStore');
    const { useWalkthroughStore } = await import('@/stores/useWalkthroughStore');
    useInputStore.setState({ composerAddress: null });
    useInlineCommentDraftStore.getState().clearDrafts({ directory: '/repo', sessionKey: 'ses_walkthrough' });
    useWalkthroughStore.setState(useWalkthroughStore.getInitialState());
    host.remove();
    globalThis.fetch = previousFetch;
    dom.happyDOM.cancelAsync();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
};

for (const scenario of scenarios) {
  test(`the phone Walkthrough preserves a ${scenario} saved under Git spelling`, () => assertSavedGitSpelling(scenario));
}
