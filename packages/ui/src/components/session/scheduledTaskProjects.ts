import { CHAT_DRAFT_PROJECT_ID } from '@/lib/chatDirectories';
import type { TaskCounts } from '@/lib/scheduledTasksApi';
import { rankByQuery } from '@/lib/search/fuzzySearch';
import type { ScheduledTaskScopeOption } from './ScheduledTaskEditorDialog';

export type ScheduledTaskScope = ScheduledTaskScopeOption & { searchTexts: string[] };

type ScopeGroup = { kind: 'plain' | 'withTasks' | 'other'; scopes: readonly ScheduledTaskScope[] };

export const groupScopes = (
  scopes: readonly ScheduledTaskScope[],
  counts: TaskCounts | null,
  query: string,
): ScopeGroup[] => {
  if (query) return [{ kind: 'plain', scopes: rankByQuery(scopes, query, (scope) => scope.searchTexts) }];
  const projects = scopes.filter((scope) => scope.id !== CHAT_DRAFT_PROJECT_ID);
  const withTasks = projects.filter((scope) => (counts?.[scope.id] ?? 0) > 0);
  if (withTasks.length === 0 || withTasks.length === projects.length) return [{ kind: 'plain', scopes }];
  return [
    { kind: 'plain', scopes: scopes.filter((scope) => scope.id === CHAT_DRAFT_PROJECT_ID) },
    { kind: 'withTasks', scopes: withTasks },
    { kind: 'other', scopes: projects.filter((scope) => !withTasks.includes(scope)) },
  ];
};
