import { describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';

import { areTitleMapsEqual, buildSessionTitleMap, EMPTY_SESSION_TITLE_MAP } from './contextPanelSessionTitles';

const state = (...session: Array<Pick<Session, 'id' | 'title' | 'agent' | 'parentID' | 'metadata'> & { updated?: number }>) => ({
  session: session.map(({ updated = 0, ...rest }): Session => ({
    ...rest, directory: '/repo', projectID: 'p', cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 0, updated },
  })),
});

describe('context panel session titles', () => {
  test('reads a chat tab title from whichever live directory holds the session', () => {
    const titles = buildSessionTitleMap(
      [state({ id: 'ses_a', title: 'Main chat', agent: 'build' }), state({ id: 'ses_b', title: 'Other project' })],
      ['ses_a', 'ses_b'],
    );

    expect(titles.get('ses_a')).toBe('Main chat');
    expect(titles.get('ses_b')).toBe('Other project');
  });

  test('starts a nested subagent tab with the recorded agent and keeps the task on rename', () => {
    const child = { id: 'ses_c', parentID: 'ses_b', title: 'Check pagination' };
    const ids = [child.id];
    expect(buildSessionTitleMap([state(child)], ids).get(child.id)).toBe('Check pagination');
    expect(buildSessionTitleMap([state({ ...child, agent: 'reviewer' })], ids).get(child.id)).toBe('reviewer · Check pagination');
    expect(buildSessionTitleMap([state({ ...child, agent: 'reviewer', title: 'Check the cursor' })], ids).get(child.id)).toBe('reviewer · Check the cursor');
  });

  test('follows a rename and leaves a session without a title to its fallback', () => {
    const states = [state({ id: 'ses_a', title: 'Main chat' }), state({ id: 'ses_b', title: '  ' }, { id: 'ses_c', title: 'Not a tab' })];
    const before = buildSessionTitleMap(states, ['ses_a', 'ses_b']);
    const after = buildSessionTitleMap([states[0]!, state({ id: 'ses_b', title: 'Renamed' })], ['ses_a', 'ses_b']);

    expect(before.has('ses_b')).toBe(false);
    expect(before.has('ses_c')).toBe(false);
    expect(after.get('ses_b')).toBe('Renamed');
    expect(areTitleMapsEqual(before, after)).toBe(false);
    expect(areTitleMapsEqual(before, buildSessionTitleMap(states, ['ses_a', 'ses_b']))).toBe(true);
  });

  test('prefers the most recently updated copy when a session sits in two stores', () => {
    const titles = buildSessionTitleMap(
      [state({ id: 'ses_w', title: 'Stale copy', updated: 1 }), state({ id: 'ses_w', title: 'Fresh copy', updated: 2 })],
      ['ses_w'],
    );
    const reversed = buildSessionTitleMap(
      [state({ id: 'ses_w', title: 'Fresh copy', updated: 2 }), state({ id: 'ses_w', title: 'Stale copy', updated: 1 })],
      ['ses_w'],
    );

    expect(titles.get('ses_w')).toBe('Fresh copy');
    expect(reversed.get('ses_w')).toBe('Fresh copy');
  });

  test('returns the shared empty map when nothing is wanted or found', () => {
    expect(buildSessionTitleMap([state({ id: 'ses_a', title: 'Main chat' })], [])).toBe(EMPTY_SESSION_TITLE_MAP);
    expect(buildSessionTitleMap([state({ id: 'ses_a', title: 'Main chat' })], ['ses_missing'])).toBe(EMPTY_SESSION_TITLE_MAP);
  });
});
