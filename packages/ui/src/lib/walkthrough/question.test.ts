import { expect, test } from 'bun:test';
import { questionPrompt, type QuestionContext } from './question';
import type { WalkthroughHunk } from './types';

const hunk = (path: string, patch: string): WalkthroughHunk => ({
  id: path, path, patch, oldPath: null, scope: 'working', status: 'added',
  header: '@@ -0,0 +1 @@', newStart: 1, added: 1, deleted: 0,
});

test('a paragraph about cost can answer who sets a limit from another file, even without citations', () => {
  const cost = hunk('cost.ts', '+countTokens()');
  const docs = hunk('control.md', '+The caller sets the limit.');
  const stop = { id: 's', title: 'Cost', hunkIds: [cost.id], prose: 'Count delegated work.', importance: 'normal' as const };
  const context: QuestionContext = {
    directory: '/repo', source: { kind: 'working-tree', scope: 'all' },
    model: { providerID: 'fixture', modelID: 'small' }, paragraph: 'Рахуємо витрати.', hunks: [cost],
    view: {
      walkthrough: { title: 'Title', focus: 'Focus', story: 'Рахуємо витрати.\n\nЩе один абзац.',
        chapters: [{ title: 'Costs', id: 'c', icon: 'doc', blurb: 'Review', stops: [stop] }] },
      stops: [{ stop, hunks: [cost], missingHunkIds: [], isStale: false, position: 1 }],
      chapters: [], isStale: false, staleStopCount: 0, hunksById: new Map([[cost.id, cost]]),
      uncoveredHunks: [hunk('large.md', '+limit'.repeat(5000)), docs, hunk('auth.ts', '-ROOT\n+OWNER')],
    },
  };
  for (const hunks of [[cost], []]) {
    const prompt = questionPrompt({ ...context, hunks }, 'Хто задає ліміт?');
    expect(prompt).toContain('The caller sets the limit.');
    expect(prompt).toContain('+OWNER');
    expect(prompt).toContain('Count delegated work.');
    expect(prompt).toContain('Ще один абзац.');
    expect(prompt).not.toContain('large.md');
    expect(prompt.length).toBeLessThanOrEqual(24000);
    if (hunks.length) expect(prompt).toContain('countTokens()');
  }
});
