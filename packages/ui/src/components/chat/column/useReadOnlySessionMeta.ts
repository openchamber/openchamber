import React from 'react';
import { namedBranch } from '@/components/session/sidebar/utils';
import { useLiveGitBranch } from '@/hooks/useMachineBranch';
import { getChatsRootsVersion, isChatDirectoryForHome, subscribeChatsRoot } from '@/lib/chatDirectories';
import { useI18n } from '@/lib/i18n';
import type { Session } from '@/lib/opencode/model';
import { normalizePath } from '@/lib/pathNormalization';
import { readLastAssistantIdentity, resolveSessionIdentity, type SessionIdentityFallback } from '@/lib/sessionIdentity';
import { isOperatorChildSession } from '@/lib/sessionOperatorChild';
import { findWorktreeHoldingDirectory } from '@/lib/worktrees/worktreePaths';
import { agentLabelById } from '@/lib/agentLabel';
import { selectConfigAgentsForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useChildStoreManager, useParentSession, useSessionSelector } from '@/sync/sync-context';

type ReadOnlySessionMetaSnapshot = {
  createdAt: number | undefined;
  parentID?: string;
  metadata?: Session['metadata'];
  directory: string | null;
  agent?: string;
  model?: Session['model'];
};

const selectMetaSnapshot = (session: Session | undefined): ReadOnlySessionMetaSnapshot | undefined => (
  session
    ? {
      createdAt: session.time?.created,
      parentID: session.parentID,
      metadata: session.metadata,
      directory: resolveGlobalSessionDirectory(session),
      agent: session.agent,
      model: session.model,
    }
    : undefined
);

const isSameMetaSnapshot = (
  left: ReadOnlySessionMetaSnapshot | undefined,
  right: ReadOnlySessionMetaSnapshot | undefined,
): boolean => {
  if (left === right) return true;
  if (!left || !right) return false;
  return left.createdAt === right.createdAt
    && left.parentID === right.parentID
    && left.metadata === right.metadata
    && left.directory === right.directory
    && left.agent === right.agent
    && left.model?.providerID === right.model?.providerID
    && left.model?.id === right.model?.id
    && left.model?.variant === right.model?.variant;
};

const useSessionMetaSnapshot = (
  sessionId: string | null,
  directory: string | undefined,
): ReadOnlySessionMetaSnapshot | null => {
  const listed = useGlobalSessionsStore(
    React.useCallback((state) => (sessionId ? state.entityById.get(sessionId) : undefined), [sessionId]),
  );
  const live = useSessionSelector(sessionId, directory, selectMetaSnapshot, isSameMetaSnapshot);
  return React.useMemo(() => {
    const listedSnap = selectMetaSnapshot(listed);
    if (!live) return listedSnap ?? null;
    if (!listedSnap) return live;
    return {
      createdAt: live.createdAt,
      parentID: live.parentID,
      metadata: live.metadata,
      directory: live.directory ?? listedSnap.directory,
      agent: live.agent ?? listedSnap.agent,
      model: live.model ?? listedSnap.model,
    };
  }, [listed, live]);
};

const useAssistantIdentityFallback = (
  sessionId: string | null,
  storeDirectory: string | null,
  enabled: boolean,
): SessionIdentityFallback | null => {
  const childStores = useChildStoreManager();
  const signature = React.useSyncExternalStore(
    React.useCallback((notify: () => void) => {
      if (!enabled || !sessionId || !storeDirectory) return () => undefined;
      return childStores.ensureChild(storeDirectory, { bootstrap: false }).subscribe((state, previous) => {
        if (state.message[sessionId] !== previous.message[sessionId]) notify();
      });
    }, [childStores, enabled, sessionId, storeDirectory]),
    React.useCallback(() => {
      if (!enabled || !sessionId || !storeDirectory) return '';
      const messages = childStores.getChild(storeDirectory)?.getState().message[sessionId];
      const fallback = readLastAssistantIdentity(messages);
      if (!fallback) return '';
      return `${fallback.agent ?? ''}\t${fallback.providerID ?? ''}\t${fallback.modelID ?? ''}\t${fallback.variant ?? ''}`;
    }, [childStores, enabled, sessionId, storeDirectory]),
    () => '',
  );
  return React.useMemo(() => {
    if (!signature) return null;
    const [agent, providerID, modelID, variant] = signature.split('\t');
    return {
      agent: agent || undefined,
      providerID: providerID || undefined,
      modelID: modelID || undefined,
      variant: variant || undefined,
    };
  }, [signature]);
};

type SessionNamesScope = {
  sessionId: string | null;
  directory: string | undefined;
};

export const useIsChildSession = (sessionId: string | null, directory: string | undefined): boolean => {
  const session = useSessionMetaSnapshot(sessionId, directory);
  return Boolean(session?.parentID) || isOperatorChildSession(session);
};

export const useSessionNames = ({ sessionId, directory }: SessionNamesScope) => {
  const { t } = useI18n();
  const session = useSessionMetaSnapshot(sessionId, directory);
  const providers = useConfigStore((state) => state.providers);
  const normalizedStoreDir = normalizePath(directory ?? null);

  const needsFallback = session !== null && (!session.agent || !session.model);
  const fallback = useAssistantIdentityFallback(sessionId, normalizedStoreDir, needsFallback);
  const identity = React.useMemo(
    () => resolveSessionIdentity({ session, providers, fallback, showUncatalogedEffort: true }),
    [fallback, providers, session],
  );

  const sessionDirectory = normalizePath(session?.directory ?? normalizedStoreDir);
  const agents = useConfigStore((state) => selectConfigAgentsForDirectory(state, sessionDirectory));
  const agentName = identity.agent ? agentLabelById(agents, identity.agent, t) : undefined;
  return { session, agentName, modelName: identity.modelName, effort: identity.effort, providerID: identity.providerID };
};

type ReadOnlySessionMeta = Omit<ReturnType<typeof useSessionNames>, 'session'> & {
  createdAt: number | undefined;
  directory: string | null;
  isChatContext: boolean;
  branch: string | null;
  parent: Session | null;
};

export const useReadOnlySessionMeta = ({ sessionId, directory, folderInBanner, archivedSpace, hideReturnToParent = false }: SessionNamesScope & {
  folderInBanner: boolean;
  archivedSpace: boolean;
  hideReturnToParent?: boolean;
}): ReadOnlySessionMeta | null => {
  const { session, ...names } = useSessionNames({ sessionId, directory });
  const homeDirectory = useDirectoryStore((state) => state.homeDirectory);
  const chatsRootsVersion = React.useSyncExternalStore(subscribeChatsRoot, getChatsRootsVersion, getChatsRootsVersion);
  const normalizedStoreDir = normalizePath(directory ?? null);
  const sessionDirectory = normalizePath(session?.directory ?? normalizedStoreDir);
  const isChatContext = React.useMemo(() => {
    void chatsRootsVersion;
    return Boolean(
      (sessionDirectory && isChatDirectoryForHome(sessionDirectory, homeDirectory))
      || (normalizedStoreDir && isChatDirectoryForHome(normalizedStoreDir, homeDirectory)),
    );
  }, [chatsRootsVersion, homeDirectory, normalizedStoreDir, sessionDirectory]);

  const showBranch = session !== null && !folderInBanner && !archivedSpace && !isChatContext;
  const worktreeMeta = useSessionUIStore(
    React.useCallback((state) => (showBranch && sessionId ? state.worktreeMetadata.get(sessionId) ?? null : null), [sessionId, showBranch]),
  );
  const metaBranch = worktreeMeta?.branch?.trim() || null;
  const branchDirectory = showBranch
    ? (normalizePath(worktreeMeta?.path ?? null) ?? sessionDirectory ?? normalizedStoreDir)
    : null;

  const liveBranch = useLiveGitBranch(branchDirectory);
  const catalogWorktreeBranch = useSessionUIStore(
    React.useCallback((state) => {
      if (!branchDirectory || liveBranch || metaBranch) return null;
      for (const worktrees of state.availableWorktreesByProject.values()) {
        const match = findWorktreeHoldingDirectory(worktrees, branchDirectory);
        const branch = match?.branch?.trim();
        if (branch) return branch;
      }
      return null;
    }, [branchDirectory, liveBranch, metaBranch]),
  );
  const branch = showBranch
    ? (liveBranch ? namedBranch(liveBranch) : namedBranch(metaBranch) ?? namedBranch(catalogWorktreeBranch))
    : null;

  const parent = useParentSession(hideReturnToParent || !session ? null : sessionId, directory);
  if (!session) return null;
  return { ...names, createdAt: session.createdAt, directory: sessionDirectory, isChatContext, branch, parent };
};
