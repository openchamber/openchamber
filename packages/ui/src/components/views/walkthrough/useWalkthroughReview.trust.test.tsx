import { act } from 'react';
import { expect, test } from 'bun:test';
import type { WalkthroughTarget } from '@/lib/walkthrough/types';
import { installDom } from '@/components/chat/engine/native/testing/dom';

const REPO = '/work/nested-repo';
const TARGET: WalkthroughTarget = { source: { kind: 'working-tree', scope: 'all' } };
const MODEL = { providerID: 'openai', modelID: 'gpt-mini' };

const review = (language: string) => ({
  title: `Review in ${language}`,
  focus: '',
  chapters: [{
    id: 'chapter-1', title: 'Data', icon: 'doc', blurb: '',
    stops: [{ id: 'stop-1', title: 'Step', hunkIds: ['h1'], importance: 'normal', prose: 'Prose' }],
  }],
});

const until = (subscribe: (listener: () => void) => () => void, reached: () => boolean) => new Promise<void>((resolve) => {
  if (reached()) { resolve(); return; }
  const unsubscribe = subscribe(() => {
    if (!reached()) return;
    unsubscribe();
    resolve();
  });
});

const renderReview = async ({ cached, trusted: startsTrusted }: { cached: boolean; trusted: boolean }) => {
  let trusted = startsTrusted;
  const reads: Array<{ language: string | null; model: string | null; source: string | null }> = [];
  let generations = 0;
  const dom = installDom(async (input: Request | string | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (url.pathname === '/api/opencode/trust') {
      if (method === 'POST') trusted = true;
      return Response.json({ directory: REPO, trusted, fingerprint: 'f1', items: [] });
    }
    if (url.pathname === '/api/walkthrough/generate') {
      generations += 1;
      trusted = false;
      return Response.json({ error: 'paused', code: 'trust-required', directory: REPO }, { status: 403 });
    }
    if (url.pathname === '/api/walkthrough') {
      const language = url.searchParams.get('language');
      reads.push({ language, model: url.searchParams.get('model'), source: url.searchParams.get('source') });
      const answer = {
        source: TARGET.source,
        walkthrough: null,
        hunks: [], hunkCount: 1,
        readiness: trusted ? { ready: true, model: MODEL } : { ready: false, reason: 'trust-required', directory: REPO },
      };
      if (!cached) return Response.json(answer);
      return Response.json({
        ...answer, walkthrough: review(language ?? 'en'), language: language ?? 'en', model: MODEL, generatedAt: '2026-12-18T00:00:00.000Z',
      });
    }
    return new Promise<Response>(() => {});
  });

  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { TooltipProvider } = await import('@/components/ui/tooltip');
  const { getOpenCodeTrustSnapshot, settleOpenCodeTrust, subscribeOpenCodeTrust } = await import('@/lib/opencodeTrust');
  const { useWalkthroughStore } = await import('@/stores/useWalkthroughStore');
  const { useWalkthroughReview } = await import('./useWalkthroughReview');
  const { WalkthroughBlocker } = await import('./WalkthroughBlocker');
  const { WalkthroughBanners } = await import('./WalkthroughControls');
  const store = useWalkthroughStore.getState();
  store.reset();
  store.selectLanguage(REPO, TARGET, 'uk');
  store.selectModel(REPO, TARGET, 'openai/gpt-mini');

  const readSettled = (count: number) => act(() => until(
    useWalkthroughStore.subscribe,
    () => reads.length === count && store.getEntry(REPO, TARGET).status === 'ready',
  ));

  const Panel = () => {
    const state = useWalkthroughReview({ directory: REPO, target: TARGET, visible: true, needsSourceSelection: false, revision: '1' });
    if (state.blocked) {
      return <WalkthroughBlocker reason={state.blocked.reason} directory={state.blocked.directory} onRetry={state.retry} onModelSaved={() => {}} />;
    }
    return <><WalkthroughBanners review={state} view={state.view} /><p>{state.entry.result?.walkthrough?.title}</p></>;
  };
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => { root.render(<I18nProvider><TooltipProvider><Panel /></TooltipProvider></I18nProvider>); });
  await readSettled(1);

  const trustButton = () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Review and trust');
  return {
    container,
    reads,
    generations: () => generations,
    trustButton,
    generate: async () => {
      await act(async () => { await store.generate(REPO, TARGET, { language: 'uk' }); });
    },
    confirmTrust: async () => {
      const readsBefore = reads.length;
      await act(async () => {
        trustButton()?.click();
        await until(subscribeOpenCodeTrust, () => getOpenCodeTrustSnapshot() !== null);
      });
      await act(async () => { expect(await settleOpenCodeTrust('trust')).toBe('saved'); });
      await readSettled(readsBefore + 1);
    },
    cleanup: async () => {
      await act(async () => root.unmount());
      store.reset();
      await dom.restore();
    },
  };
};

const UKRAINIAN_READ = { language: 'uk', model: 'openai/gpt-mini', source: JSON.stringify(TARGET.source) };

test('trusting the folder from the blocker reads the selected language again', async () => {
  const panel = await renderReview({ cached: false, trusted: false });
  try {
    expect(panel.container.textContent).toContain('Folder trust required');
    await panel.confirmTrust();
    expect(panel.trustButton()).toBeUndefined();
    expect(panel.reads).toEqual([UKRAINIAN_READ, UKRAINIAN_READ]);
  } finally {
    await panel.cleanup();
  }
});

test('trusting the folder from the banner keeps the cached review in its language', async () => {
  const panel = await renderReview({ cached: true, trusted: false });
  try {
    expect(panel.container.textContent).toContain('Folder trust required');
    expect(panel.container.textContent).toContain('Review in uk');
    await panel.confirmTrust();
    expect(panel.trustButton()).toBeUndefined();
    expect(panel.container.textContent).toContain('Review in uk');
    expect(panel.reads).toEqual([UKRAINIAN_READ, UKRAINIAN_READ]);
  } finally {
    await panel.cleanup();
  }
});

test('a folder that loses trust before Generate offers the prompt, and trusting it does not generate', async () => {
  const panel = await renderReview({ cached: false, trusted: true });
  try {
    expect(panel.trustButton()).toBeUndefined();
    await panel.generate();
    expect(panel.container.textContent).toContain('cannot read models in nested-repo');
    await panel.confirmTrust();
    expect(panel.trustButton()).toBeUndefined();
    expect(panel.reads).toEqual([UKRAINIAN_READ, UKRAINIAN_READ]);
    expect(panel.generations()).toBe(1);
  } finally {
    await panel.cleanup();
  }
});
