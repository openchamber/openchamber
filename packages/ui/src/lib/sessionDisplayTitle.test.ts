import { describe, expect, test } from 'bun:test';

import type { Session } from '@/lib/opencode/model';
import { formatSubagentAgent, sessionDisplayTitle, subagentRowDetail, subagentTaskLabel } from './sessionDisplayTitle';

const baseSession = (overrides: Partial<Session> = {}): Session => ({
  id: 'ses_1',
  projectID: 'proj',
  directory: '/repo',
  title: 'Review pagination behavior',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  ...overrides,
});

describe('sessionDisplayTitle', () => {
  test('normalizes built-in agent casing in English and preserves custom agent casing', () => {
    expect(formatSubagentAgent('General')).toBe('general');
    expect(formatSubagentAgent('Explore')).toBe('explore');
    expect(formatSubagentAgent('Code-Reviewer')).toBe('Code-Reviewer');
    expect(formatSubagentAgent('semantic-check')).toBe('semantic-check');
    expect(formatSubagentAgent('   ')).toBe(undefined);
  });

  test('localizes built-in agent names outside English without changing custom names', () => {
    const localize = {
      locale: 'es',
      t: (key: string) => ({ 'agents.builtin.general': 'Generalista', 'agents.builtin.explore': 'Explorar' }[key] ?? key),
    };
    expect(formatSubagentAgent('General', localize)).toBe('Generalista');
    expect(formatSubagentAgent('explore', localize)).toBe('Explorar');
    expect(formatSubagentAgent('reviewer', localize)).toBe('reviewer');
  });

  test('formats agent and task without duplicating identical or already-prefixed labels', () => {
    expect(subagentTaskLabel('reviewer', 'Review pagination behavior')).toBe('reviewer · Review pagination behavior');
    expect(subagentTaskLabel('General', 'Verify TypeScript bump')).toBe('general · Verify TypeScript bump');
    expect(subagentTaskLabel('explore', 'Explore')).toBe('explore');
    expect(subagentTaskLabel('reviewer', 'reviewer · Review pagination behavior')).toBe('reviewer · Review pagination behavior');
    expect(subagentTaskLabel(undefined, 'Verify TypeScript bump')).toBe('Verify TypeScript bump');
    expect(subagentTaskLabel('reviewer', '')).toBe('reviewer');
    expect(subagentTaskLabel(undefined, '  ')).toBe('');
  });

  test('drops row details that only repeat the raw or localized agent name', () => {
    expect(subagentRowDetail('Explore', 'explore', 'Explore')).toBe(undefined);
    expect(subagentRowDetail('Explore', 'الاستكشاف', 'Explore')).toBe(undefined);
    expect(subagentRowDetail('reviewer', 'reviewer', 'reviewer')).toBe(undefined);
    expect(subagentRowDetail('Review pagination', 'reviewer', 'reviewer')).toBe('Review pagination');
    expect(subagentRowDetail('  ', 'reviewer', 'reviewer')).toBe(undefined);
  });

  test('prefixes nested subagent sessions and leaves root, review, and btw sessions untouched', () => {
    expect(sessionDisplayTitle(baseSession({ parentID: 'ses_parent', agent: 'reviewer' }))).toBe('reviewer · Review pagination behavior');
    expect(sessionDisplayTitle(baseSession({ parentID: 'ses_parent', agent: undefined }))).toBe('Review pagination behavior');
    expect(sessionDisplayTitle(baseSession({ agent: 'build' }))).toBe('Review pagination behavior');
    expect(sessionDisplayTitle(baseSession({
      parentID: 'ses_parent',
      agent: 'reviewer',
      metadata: { openchamber: { kind: 'review', originalSessionID: 'ses_parent' } },
    }))).toBe('Review pagination behavior');
    expect(sessionDisplayTitle(baseSession({
      parentID: 'ses_parent',
      agent: 'build',
      metadata: { openchamber: { kind: 'btw', originalSessionID: 'ses_parent' } },
    }))).toBe('Review pagination behavior');
  });
});
