import { cleanup, signal, untracked } from "nsh";
import { cyclePermissionMode, handleLockedPermissionModeClick } from "@/components/chat/permissionAutoAccept";
import { usePermissionModesLock } from "@/hooks/usePermissionModesLock";
import { getChatsRoot } from "@/lib/chatDirectoryRoots";
import type { Metadata } from "@/lib/opencode/model";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { patchSessionMetadata } from "@/sync/session-actions";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { permissionModesLockLabelKey, selectPermissionModesLock, usePermissionHookStore } from "@/stores/usePermissionHookStore";
import { selectSafetyNetAvailable, useRoutingStore } from "@/stores/useRoutingStore";
import { useUIStore } from "@/stores/useUIStore";
import { trace } from "../../testbuild/trace";
import {
  displayedPermissionMode,
  linkedParentOf,
  permissionModeForNewSession,
  sessionPermissionModeOf,
  withSessionPermissionMode,
  type PermissionMode,
} from "@/stores/utils/permissionAutoAccept";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useBtwStore } from "@/stores/useBtwStore";

import { t } from "../../lib/i18n";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { getRuntimeKey } from "../../state/runtime-switch";
import { toast } from "../../ui/toast";
import { parseRowMetadata } from "../chat/chat-data";

type ListedRow = { id: string; parentId?: string | null; metadata?: string | null };

export type PermissionControlInput = {
  sessionId: () => string | null;
  /** The new-session draft is shown. */
  draft: () => boolean;
  /** The composer's directory: the session's, or the folder the draft starts in. */
  directory: () => string;
  rows: () => readonly ListedRow[];
  /** The btw composer while it shows: its parent, and its fork once that exists. */
  btw?: () => { parentId: string; forkId: string | null } | null;
};

const LINEAGE_LIMIT = 32;

/**
 * A session's mode as React's permission store reads it outside VS Code (`metadataModeOf`): its own
 * metadata's mode, else its parent's (the `parentID` or OpenChamber's linked parent), on the listed rows.
 */
const sessionModeOf = (rows: readonly ListedRow[], sessionId: string, pending: Record<string, PermissionMode> = {}): PermissionMode => {
  let current: string | undefined = sessionId;
  for (let depth = 0; current && depth < LINEAGE_LIMIT; depth += 1) {
    const row = rows.find((item) => item.id === current);
    const metadata = parseRowMetadata(row?.metadata);
    const mode = pending[current] ?? sessionPermissionModeOf(metadata);
    if (mode) return mode;
    current = row?.parentId ?? linkedParentOf(metadata) ?? undefined;
  }
  return "ask";
};

/**
 * The composer's permission control, as React's useComposerControls builds it: the mode shown, its
 * lock (usePermissionModesLock on React's effective directory) and the cycle. The draft's mode is
 * `newSessionDraft.permissionMode`, else the Settings default, and a press cycles it through
 * `setDraftPermissionMode`. An open session shows its mode from its metadata and cycles it through
 * patchSessionMetadata, as React's permissionStore.setSessionMode does outside VS Code.
 */
export function createPermissionControl(input: PermissionControlInput) {
  const draftState = select(useSessionUIStore, (state) => state.newSessionDraft);
  const defaultMode = select(useUIStore, (state) => state.permissionDefaultMode);
  const safetyAvailable = select(useRoutingStore, selectSafetyNetAvailable);
  const allowedModes = select(useEnterprisePolicyStore, (state) => state.permissionModes);
  const btwPanels = select(useBtwStore, (state) => state.byParent);

  // The composer already resolves the draft's session directory. The bootstrap root can differ.
  const effectiveDirectory = (): string | null => {
    if (input.sessionId()) return input.directory() || null;
    const draft = draftState();
    if (draft.open && draft.target === "chat") return draft.preparedChatDirectory ?? getChatsRoot();
    return input.directory() || null;
  };
  const lock = useHook(() => usePermissionModesLock(effectiveDirectory()));

  // React's permission store keeps `pending[sessionId]` over the metadata until the write settles
  // (permissionStore.setSessionMode), so the mode a press picks shows at once.
  const pending = signal<Record<string, PermissionMode>>({});

  const mode = (): PermissionMode => {
    // React's useComposerControls: the btw composer shows its fork's mode, or, before the fork
    // exists, the mode the question will start it in (`pendingPermissionMode`, else the default).
    const btw = input.btw?.();
    if (btw) return btw.forkId ? sessionModeOf(input.rows(), btw.forkId, pending()) : btwPanels()[btw.parentId]?.pendingPermissionMode ?? defaultMode();
    const sessionId = input.sessionId();
    return sessionId ? sessionModeOf(input.rows(), sessionId, pending()) : draftState().permissionMode ?? defaultMode();
  };
  const shown = (): PermissionMode => (lock() ? "ask" : displayedPermissionMode(mode(), safetyAvailable(), allowedModes()));
  const scopeSession = () => input.btw?.()?.forkId ?? input.sessionId();
  // React: Boolean(permissionScopeSessionId || newSessionDraftOpen) — an open session cycles too.
  const interactive = () => Boolean(input.sessionId()) || input.draft();

  // React's permissionStore.setSessionMode (desktop): the new mode goes into the session's metadata
  // through patchSessionMetadata, and `pending` carries it until that write settles.
  const setSessionMode = async (sessionId: string, next: PermissionMode): Promise<void> => {
    const directory = effectiveDirectory() ?? undefined;
    const runtimeKey = getRuntimeKey();
    pending.set({ ...pending(), [sessionId]: next });
    try {
      await patchSessionMetadata(sessionId, directory, (metadata) => withSessionPermissionMode(metadata, next), runtimeKey);
    } finally {
      const settled = { ...pending() };
      if (settled[sessionId] === next) delete settled[sessionId];
      pending.set(settled);
    }
  };

  const cycle = () => {
    const btw = input.btw?.();
    // React leaves a btw composer's mode to the panel's pendingPermissionMode, which NSH reads in
    // mode() but has no writer for; writing the parent's metadata instead would be wrong.
    if (btw && !btw.forkId) return;
    cyclePermissionMode({
      permissionScopeSessionId: scopeSession(),
      newSessionDraftOpen: input.draft(),
      currentMode: mode(),
      safetyAvailable: safetyAvailable(),
      allowedModes: allowedModes(),
      setDraftPermissionMode: useSessionUIStore.getState().setDraftPermissionMode,
      setSessionMode,
      onOpenSessionFirst: () => toast.error(t("chat.chatInput.toast.openSessionFirst")),
      onToggleFailed: () => toast.error(t("chat.chatInput.toast.togglePermissionAutoAcceptFailed")),
    });
  };

  const onCycle = () => untracked(() => {
    const current = lock();
    // Look runs with trace=composer: what the press sees and what the draft holds after it.
    trace("composer", "permission-cycle", { open: useSessionUIStore.getState().newSessionDraft.open, mode: mode(), safety: safetyAvailable(), allowed: allowedModes(), lock: current });
    queueMicrotask(() => trace("composer", "permission-cycle-after", { open: useSessionUIStore.getState().newSessionDraft.open, mode: useSessionUIStore.getState().newSessionDraft.permissionMode ?? null }));
    if (!current) {
      cycle();
      return;
    }
    const runtimeKey = getRuntimeKey();
    const draftId = draftState().draftId;
    const sessionId = scopeSession();
    const directory = effectiveDirectory();
    const ownsScope = () => runtimeKey === getRuntimeKey() && interactive()
      && effectiveDirectory() === directory
      && (sessionId ? scopeSession() === sessionId : draftState().open && draftState().draftId === draftId);
    void handleLockedPermissionModeClick({
      lock: current,
      effectiveDirectory: directory,
      refreshLock: async (directory) => {
        await usePermissionHookStore.getState().refresh(directory, { force: true });
        if (!ownsScope()) return "stale";
        return selectPermissionModesLock(directory)(usePermissionHookStore.getState()) ?? "unlocked";
      },
      onStillLocked: (next) => {
        if (!ownsScope()) return;
        toast.info(t(permissionModesLockLabelKey(next)), { id: "permission-modes-lock" });
      },
      onUnlocked: () => {
        if (!ownsScope()) return;
        if (displayedPermissionMode(mode(), safetyAvailable(), allowedModes()) !== "ask") return;
        cycle();
      },
    });
  });

  // React's useKeybind('toggle_permission_auto_accept'), the shortcut the control's tooltip names.
  cleanup(shortcutRegistry.register("toggle_permission_auto_accept", () => {
    if (!untracked(interactive)) return false;
    onCycle();
  }));

  return {
    footer: () => ({
      permissionMode: shown(),
      isPermissionAutoAcceptInteractive: interactive(),
      permissionModesLock: lock(),
      onCyclePermissionMode: onCycle,
    }),
  };
}

/**
 * The draft's metadata with the mode its session starts in, as React applies it right after
 * createSession (`permissionModeForNewSession`, then setSessionMode's `withSessionPermissionMode`):
 * the mode picked in the draft, else the Settings default for a session in an isolated space.
 */
export function withDraftPermissionMode(metadata: Metadata | undefined, isolated: boolean, draftMode?: PermissionMode): Metadata | undefined {
  const mode = permissionModeForNewSession(
    draftMode,
    isolated,
    useUIStore.getState().permissionDefaultMode,
  );
  return mode ? withSessionPermissionMode(metadata ?? {}, mode) : metadata;
}
