import { afterEach, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Session } from '@/lib/opencode/model';
import type { WorktreeMetadata } from '@/types/worktree';
import { I18nProvider } from '@/lib/i18n';
import { applyNodeMarks, parseNodeMarks, useNodesStore } from '@/lib/locations/nodes-store';
import { createSessionOwnershipIndex } from '../sessions/sessionOwnership';
import { buildWorktreeByPathIndex } from '../worktreeIndex';
import { useSidebarChatGroups } from './useSidebarChatGroups';

const STUDIO = 'a1b2c3d4e5f6';
const LAPTOP = 'b2c3d4e5f6a1';
type Capture = { groups?: ReturnType<typeof useSidebarChatGroups> };
const session = (id: string, directory: string, parentID?: string): Session => ({
  id, directory, parentID, title: id, projectID: 'global', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});

afterEach(() => useNodesStore.getState().resetForRuntimeSwitch());

test('workers of a chat take their own worktree, but not one around a separately registered checkout', () => {
  applyNodeMarks(parseNodeMarks([STUDIO, LAPTOP].map((id) => (
    { id, name: id, state: 'complete', reach: 'online', hubName: 'desk', chatsRoots: [`/nodes/${id}/srv/chats`], projects: [] }
  ))));
  const chats = [STUDIO, LAPTOP].map((id) => session(id, `/nodes/${id}/srv/chats/day/chat`));
  const childrenMap = new Map(chats.map(({ id }) => [id, [
    session(`${id}-feat`, '/wt/feat/src', id), session(`${id}-tools`, '/wt/feat/tools/src', id),
  ]]));
  const feat: WorktreeMetadata = { path: '/wt/feat', projectDirectory: '/repo', branch: 'feat', label: 'feat' };
  const projects = [{ id: 'repo', normalizedPath: '/repo' }, { id: 'tools', normalizedPath: '/wt/feat/tools' }];
  const worktrees = new Map([['/repo', [feat]]]);
  const captured: Capture = {};
  const Harness = () => {
    captured.groups = useSidebarChatGroups({
      collection: { chatSessions: chats, childrenMap, nestedSessionIds: new Set(), archivedSessions: [] },
      separateMachines: [{ nodeId: STUDIO, name: 'studio', hubName: 'desk', projectIds: new Set(), sections: [], hiddenSections: [] }],
      showSubagentSessions: true, isVSCode: false, showInlineArchived: false,
      worktreeMetadata: new Map(),
      allWorktreeByPath: buildWorktreeByPathIndex(worktrees, projects),
      sessionOwners: createSessionOwnershipIndex([...childrenMap.values()].flat(), projects, worktrees, false).bySessionId,
    });
    return null;
  };
  renderToStaticMarkup(<I18nProvider><Harness /></I18nProvider>);

  for (const [id, group] of [[LAPTOP, captured.groups?.chatGroup], [STUDIO, captured.groups?.machineChatGroups.get(STUDIO)]] as const) {
    const children = group?.sessions[0]?.children ?? [];
    expect(children.map((child) => [child.session.id, child.worktree])).toEqual([[`${id}-feat`, feat], [`${id}-tools`, null]]);
  }
});
