import { effect, signal, type Accessor } from "nsh";

import { applySessionFolderDrop } from "@/components/session/sidebar/folders/sessionFolderDrop";
import type { ProjectSection } from "@/components/session/sidebar/projects/sessionProjectRender";
import { removeFolderFromSections } from "@/components/session/sidebar/sections/sectionActions";
import type { SessionSidebarOwnerAuthority } from "@/components/session/sidebar/sessionSidebarRowModel";
import { getGroupFolderOwnerKey, getSessionFolderOwnerKey, getSessionFolderScopes } from "@/components/session/sidebar/sessions/sessionFolderIdentity";
import type { SessionGroup, SessionGroupFolderScope } from "@/components/session/sidebar/types";
import { normalizePath } from "@/lib/pathNormalization";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSyncRuntime } from "@/sync/sync-runtime-context";

import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import type { SessionProjectScrollerActions } from "../../ui/session-project-scroller";

export type SidebarFoldersInput = {
  sections: Accessor<readonly ProjectSection[]>;
  chatGroup: Accessor<SessionGroup | null>;
  hiddenFolderScopes: Accessor<ReadonlyMap<string, readonly SessionGroupFolderScope[]>>;
  showOtherMachines: Accessor<boolean>;
  complete: Accessor<boolean>;
  loadedDirectories: Accessor<ReadonlySet<string>>;
};

type FolderActions = Pick<SessionProjectScrollerActions,
  "toggleFolder" | "createFolder" | "renameFolder" | "deleteFolder" | "removeFolderFromSections" | "dropSessionIntoFolder" | "confirmFolderDeletion">;

export function sidebarFolders(input: SidebarFoldersInput) {
  const foldersMap = select(useSessionFoldersStore, (state) => state.foldersMap);
  const collapsedFolderIds = select(useSessionFoldersStore, (state) => state.collapsedFolderIds);
  const remoteSessions = select(useSessionFoldersStore, (state) => (input.showOtherMachines() ? state.remoteSessions : undefined));
  const confirmDeletion = select(useUIStore, (state) => state.showDeletionDialog);
  const childStores = useHook(() => useSyncRuntime().childStores);
  const bootstrapVersion = signal(0);
  effect(() => {
    const unsubscribe = childStores().subscribeBootstrap(() => bootstrapVersion.update((version) => version + 1));
    return () => { unsubscribe(); };
  });
  const loadedDirectory = (directory: string): boolean => (
    input.loadedDirectories().has(directory) || childStores().getBootstrapState(directory) === "complete"
  );

  const authorityByOwner = memo(() => {
    const authority = new Map<string, SessionSidebarOwnerAuthority>();
    bootstrapVersion();
    const complete = input.complete();
    for (const section of input.sections()) {
      for (const group of section.groups) {
        const ownerKey = getGroupFolderOwnerKey(section.project.id, group);
        if (!ownerKey) continue;
        const hidden = group.isMain ? input.hiddenFolderScopes().get(section.project.normalizedPath) : undefined;
        const scopes = [...getSessionFolderScopes(group), ...(hidden ?? [])];
        const current = authority.get(ownerKey);
        const scopeKeys = [...new Set([...(current?.scopeKeys ?? []), ...scopes.map((scope) => scope.scopeKey)])];
        const incompleteScopeKeys = [...new Set([...(current?.incompleteScopeKeys ?? []), ...scopes.flatMap((scope) => {
          const directory = normalizePath(scope.directory);
          return directory && !loadedDirectory(directory) ? [scope.scopeKey] : [];
        })])];
        authority.set(ownerKey, { scopeKeys, complete, incompleteScopeKeys });
      }
    }
    const chats = input.chatGroup();
    if (chats) {
      const ownerKey = getSessionFolderOwnerKey(null, chats.directory);
      if (ownerKey) authority.set(ownerKey, { scopeKeys: getSessionFolderScopes(chats).map((scope) => scope.scopeKey), complete });
    }
    return authority;
  });

  const store = useSessionFoldersStore.getState;
  const actions: FolderActions = {
    toggleFolder: (id) => store().toggleFolderCollapse(id),
    createFolder: (scope, name) => store().createFolder(scope, name),
    renameFolder: (scope, id, name) => store().renameFolder(scope, id, name),
    deleteFolder: (scope, id) => store().deleteFolder(scope, id),
    removeFolderFromSections,
    get confirmFolderDeletion() { return confirmDeletion(); },
    dropSessionIntoFolder: ({ source, target, rowModel }) => {
      const row = rowModel.rows.find((candidate) => candidate.kind === "session" && candidate.key === source.key);
      if (row?.kind !== "session" || row.node.session.id !== source.id || row.archived || !row.ownerKey) return;
      const folders = store().foldersMap;
      applySessionFolderDrop({
        sessionId: source.id,
        sessionOwnerKey: row.ownerKey,
        target,
        authority: rowModel.folderAuthorityByOwner.get(row.ownerKey),
        filedScopeKeys: Object.keys(folders).filter((scopeKey) => folders[scopeKey]?.some((folder) => folder.sessionIds.includes(source.id))),
        removeSessionFromFolder: store().removeSessionFromFolder,
        addSessionToFolder: store().addSessionToFolder,
      });
    },
  };

  return { foldersMap, collapsedFolderIds, remoteSessions, authorityByOwner, actions };
}
