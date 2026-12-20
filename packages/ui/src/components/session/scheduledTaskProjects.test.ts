import { describe, expect, test } from 'bun:test';
import { CHAT_DRAFT_PROJECT_ID } from '@/lib/chatDirectories';
import type { TaskCounts } from '@/lib/scheduledTasksApi';
import { groupScopes } from './scheduledTaskProjects';

const scopes = [CHAT_DRAFT_PROJECT_ID, 'web', 'api', 'docs', 'billing'].map((id) => ({ id, label: id, searchTexts: [id] }));
const shown = (counts: TaskCounts | null, query = '') => (
  groupScopes(scopes, counts, query).map((group) => [group.kind, group.scopes.map((scope) => scope.id)])
);

describe('project groups of the Scheduled tasks page', () => {
  test('projects with tasks come first and both groups keep the sidebar order', () => {
    expect(shown({ billing: 1, api: 4, web: 0 })).toEqual([
      ['plain', [CHAT_DRAFT_PROJECT_ID]],
      ['withTasks', ['api', 'billing']],
      ['other', ['web', 'docs']],
    ]);
  });

  test('the list stays in one group when the counts are unknown or split nothing', () => {
    const whole = [['plain', scopes.map((scope) => scope.id)]];
    expect(shown(null)).toEqual(whole);
    expect(shown({ [CHAT_DRAFT_PROJECT_ID]: 2 })).toEqual(whole);
    expect(shown({ web: 1, api: 1, docs: 1, billing: 1 })).toEqual(whole);
  });

  test('a search looks through every project, with tasks or without', () => {
    expect(shown({ api: 1 }, 'docs')).toEqual([['plain', ['docs']]]);
    expect(shown({ api: 1 }, 'zzz')).toEqual([['plain', []]]);
  });
});
