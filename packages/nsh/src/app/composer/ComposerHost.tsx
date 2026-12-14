import { cleanup, colorScheme, computed, effect, keyboardFrame, keymap, platform, signal, untracked, Text, View, type Accessor } from "nsh";
import { draftSessionMetadata } from "@/sync/draft-session-metadata";
import { Data } from "openchamber-native";
import { phoneSurface } from "../../host/phone-surface";
import { createMobileComposerShell } from "../../mobile/composer-shell";
import { useContext, useMemo } from "react";

import { useDraftHeading } from "@/components/chat/useDraftHeading";
import { getCycledPrimaryAgentName, type MobileControlsPanel } from "@/components/chat/mobileControlsUtils";
import { cycleThinkingVariant } from "@/lib/cycleThinkingVariant";
import { AUTO_PROVIDER_ID, isAutoModel } from "@/lib/routing/autoModel";
import { useTabletLayout } from "@/lib/device";
import type { ResolvedStarter } from "@/components/chat/useDraftStarters";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { normalizePath } from "@/components/chat/composer/attachments/filePaths";
import { formatShortcutForDisplay } from "@/lib/shortcuts/bindings";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { traitsOf } from "@/lib/locations/traits";
import { getDefaultTheme } from "@/lib/theme/themes";
import { isChatActionUnavailable } from "@/components/connection/connectionRecovery";
import { captureChatDirectoryCleanup, getChatsRoot, subscribeChatsRoot } from "@/lib/chatDirectories";
import { opencodeClient } from "@/lib/opencode/client";
import { attachmentBasename, withMissingCitations } from "@/lib/attachmentIdentity";
import { NEW_CHAT_DRAFT_DIRECTORY, resolveWorkDraftComposerKey } from "@/components/chat/composer/input/composerDraftIdentity";
import { createChatDraftIdentity, workDraftComposerKey } from "@/lib/chatDraftPersistence";
import { noteDraftSendWaiting, waitForPendingDraftWorktreeRequest } from "@/lib/worktrees/pendingDraftWorktree";
import { useUIStore } from "@/stores/useUIStore";
import { appendInlineText, appendWithLineBreaks, withLeadingSlashCommand } from "@/components/chat/composer/text";
import { composerReferenceKey, withComposerReferences, type ComposerReference } from "@/components/chat/composer/composerReferences";
import { readLinkedReferences, useDraftLinkedReferences, useLinkedReferenceDrafts } from "@/components/chat/composer/linkedReferenceDrafts";
import { referencesLinkedIn, referenceTextLink } from "@/components/chat/composer/referenceLinks";
import { setComposerFocusForwarder } from "@/components/chat/composer/editor/dom";
import { reservedComposerCommandNames, routeGuestSlashCommand } from "@/components/chat/composer/submit/guestCommands";
import { useComposerConfigDirectory } from "@/hooks/useComposerConfigDirectory";
import { useGuestCommands } from "@/hooks/useGuestSurfaces";
import { guestAttachContextText } from "@/lib/guests/attach-text";
import { useGuestDialogStore } from "@/lib/guests/dialog-store";
import type { GuestCommandRoute } from "@/lib/guests/commands";
import { runGuestCommand } from "@/lib/guests/run-command";
import { useAuthSessionStore } from "@/lib/runtime-auth-expiry";
import { selectCommandsForComposer, useCommandsStore } from "@/stores/useCommandsStore";

import { setComposerKeyRedirect } from "./composer-key-redirect";
import { useInlineCommentDraftStore, type InlineCommentDraft, type InlineCommentDraftTarget } from "@/stores/useInlineCommentDraftStore";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { useInputStore } from "@/sync/input-store";
import { waitForPendingRevert } from "@/sync/session-actions";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { parseSlashCommand } from "@/components/chat/composer/submit/slashCommands";
import { createComposerSubmitErrorMessage } from "@/components/chat/composer/input/createComposerSubmitErrorMessage";
import { toJsonRecord } from "@/lib/opencode/json";
import { btwModelAvailability, resolveBtwSelection, useBtwStore } from "@/stores/useBtwStore";
import { selectAutoReady, useRoutingStore } from "@/stores/useRoutingStore";
import { useSessionGoalArmStore } from "@/stores/useSessionGoalArmStore";
import { useSelectionStore } from "@/sync/selection-store";
import { useContextStore } from "@/stores/contextStore";
import { agentLabel } from "@/lib/agentLabel";

import { createLiveDrafts } from "../../chat/live-drafts";
import { livePermissionActions, pendingPermissions } from "../../chat/contracts/permission";
import { BTW_BOUNDARY_INSTRUCTION } from "@/lib/btw";
import { LiveBtwBody } from "../btw/LiveBtwBody";
import { permissionRequestOf } from "../btw/btw-requests";
import { btwActions, type BtwPicks } from "../btw/btw-actions";
import { btwHoldsDock, btwPendingComposerKey, createBtwPanelState, forgetStartedFork, holdActiveBtwComposer, noteStartedFork } from "../btw/btw-state";
import type { FloatingPanelClearance } from "../../ui/composer-floating-panel";
import { useProjectsInSidebarOrder } from "../../ported/components/session/sidebar/list/useProjectsInSidebarOrder";
import { focusContextPanelOwner } from "../../host/context-panel-window";
import { t, template } from "../../lib/i18n";
import { translateUi } from "../../lib/i18n/ui-translate";
import { sessions as listed, status as connectionStatus } from "../../sources/desktop-data";
import { promptAttachment } from "../../sources/live-source";
import { select, snapshot } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { useRepositoryReferenceProvider } from "@/components/references/referenceSources";
import { useSessionActivity } from "@/hooks/useSessionActivity";
import { captureRuntimeInstance, getRuntimeApiBaseUrl, getRuntimeKey } from "../../state/runtime-switch";
import { allocateComposerAttachmentId, Composer } from "../../ui/composer/Composer";
import type { ComposerApi, ComposerMessage } from "../../ui/composer/Composer";
import type { SessionEntry } from "../../ui/composer/suggestions";
import { composerFooterClasses } from "../../ui/composer-footer.states";
import { IconButton } from "../../ui/icon-button";
import { ComposerContextRows } from "../../ui/composer-context-rows";
import { ComposerStatusStrip } from "../../ui/composer-status-strip";
import { SessionGoalRow } from "../../ui/session-goal-row";
import { localStorageState, pendingStorageWrites, recoverStorage, subscribeStorageState } from "../../state/storage";
import { flushDeferredStorage } from "@/stores/utils/safeStorage";
import { toast } from "../../ui/toast";
import { useComposerAbortEscape } from "../../ported/hooks/useComposerAbortEscape";
import { selectConfigAgentsForDirectory, useConfigStore } from "@/stores/useConfigStore";
import { renderComposerForm } from "../../ui/render-composer-form";
import { createComposerAutocomplete } from "./composer-autocomplete";
import { sendSlashCommand } from "./slash-command-send";
import { SharedTrustConfirmDialog } from "../../ui/shared-trust-confirm-dialog";
import { MobileAgentButton } from "../../ui/mobile-agent-button";
import { MobileEffortButton } from "../../ui/mobile-effort-button";
import { MobileModelButton } from "../../ui/mobile-model-button";
import { ModelControls } from "../../ui/model-controls";
import { MobileDraftTargetSheets } from "../../ui/draft-target-selectors";
import {
  getProjectDisplayLabel,
  draftHoldsTarget,
  seedDraftDirectory,
  selectDraftDirectory,
  selectDraftProject,
} from "../draft/draft-target";
import { createDraftQuickWorktree } from "../draft/quick-worktree";
import { takeArmedGoal } from "../goals/armed-goal";
import { clearSessionGoal, setSessionGoal, setSessionGoalStatus } from "../goals/goal-actions";
import { observeGoalObjective } from "../goals/goal-objective";
import { observeGoalCheckAvailable, observeSessionGoal } from "../goals/goal-state";
import { createLatestReplyChoice } from "./latest-reply-choice";
import { createComposerChoices, explicitDraftPicks, hydrateDraftDefaults, markOutsideComposerPick, pendingWorktreePicks } from "./composer-choices";
import { createDraftTargetState } from "./draft-target-state";
import { createComposerPromptHistory } from "./prompt-history";
import { prepareMentionAttachments } from "./mention-attachments";
import { removeReceivedPageReference } from "./received-page-context";
import { deliverWithContext, moveComposerContext, takeComposerContext } from "./composer-context";
import { createComposerDictationTrigger } from "./dictation-trigger";
import { createModelPickerHost } from "./model-picker-host";
import { createParallelRun } from "./parallel-run";
import { liveForms } from "./live-forms";
import { createPermissionControl, withDraftPermissionMode } from "./permission-control";

export type ComposerHostProps = {
  /** The open session, `null` while the new-session draft is shown. */
  sessionId: string | null;
  /** The session's directory, or the folder the new session starts in (empty: none chosen yet). */
  directory: string;
  /** The new-session draft is shown: Send starts a session in `directory`. */
  draft: boolean;
  /**
   * The shown session's transcript reports a turn in flight. The native session list can keep the
   * row idle for a running turn, so this is what turns the action button into Stop.
   */
  sessionWorking?: Accessor<boolean>;
  /**
   * Called once the server took the message; `started` for a session the draft created, with the
   * directory it started in (a Chats draft's own new folder, a pending worktree's path).
   */
  scrollToBottomOnSend?: () => void;
  onSent?: (result: { sessionId: string; started: boolean; directory: string }) => void;
  /** The draft's project or branch target changed to `directory` (desktop draft). */
  onDirectoryChange?: (directory: string | null) => void;
  placeholder?: string;
  /**
   * The open session's /btw side conversation: the command, the panel over the composer and its
   * composer. One composer at a time holds it (the data layer follows one side session): the main
   * chat column's.
   */
  btw?: boolean;
  /** How far the open floating panel (the history search or the btw panel) reaches above the composer, for the column's fade, tail and riders. */
  onFloatingPanelClearance?: (clearance: FloatingPanelClearance | null) => void;
  testID?: string;
};

const NO_OPTIONS: readonly never[] = [];
const NO_COMMANDS: readonly never[] = [];
/** The commands the live composer completes: React's /btw, which it lists while a session is open (CommandAutocomplete). */
const BTW_COMMANDS = () => [{ name: "btw", description: t("chat.commandAutocomplete.command.btwDescription") }];
const noop = () => undefined;

/** The server's reason, as React's composer shows it, or React's own fallback. */
const failure = (error: unknown): string => {
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return text || t("chat.chatInput.toast.messageSendFailed");
};
/** React's getSubmitErrorMessage for a /btw question that could not start its fork. */
const btwFailure = (error: unknown): string => createComposerSubmitErrorMessage(translateUi)(error, t("chat.btw.toast.createFailed"));
const splitPick = (model: { providerId: string; modelId: string } | null) => (model ? `${model.providerId}/${model.modelId}` : null);

type RootBranch = { path: string; branch: string } | null;

/**
 * The chat column's composer on live data, drawn by the ported composer form
 * (`renderComposerForm`, React's `renderComposerForm`): on the desktop new-session draft React's
 * draft presentation (the heading with its project picker, the project / branch / Session-Lead
 * targets on the composer's edges, the starter chips under it), then the composer surface with the
 * live editor (`Composer` in its bare mode: text, attachments, drops, pastes, completions) and
 * React's footer (attachments menu, permission and goal buttons, model picker list, effort and
 * agent, Send). The permission control is React's (`permission-control.ts`): it cycles the draft's
 * mode and shows an open session's mode without changing it. Sends with `Data.prompt`, with the
 * agent, model and effort picked in the footer, creating a session for a new draft. Keeps each
 * session's unsent draft and restores it with the error, as React does, when the server refuses a
 * message.
 *
 * Not drawn from data yet (React's empty or disabled state instead): Stop (no native abort), the
 * follow-up queue (Send waits while a turn runs), cycling an open session's permission mode, the
 * dictation, repository and tracker references, file / command / skill completions,
 * the session's current model and effort, custom and project starter chips, machine and space
 * targets, and the phone's collapsed pill (the phone keeps the editor open).
 */
const drafts = createLiveDrafts();
const sessionKey = (id: string, runtimeKey = getRuntimeKey()) => JSON.stringify([runtimeKey, id]);
const folderDraftKey = (directory: string, workId?: string | null) => JSON.stringify([getRuntimeKey(), "draft", directory, workId ?? null]);
const draftSendKey = (draftId: number) => JSON.stringify([getRuntimeKey(), draftId]);
type DraftPicker = "machine" | "project" | "branch";
const hasMessage = (message: ComposerMessage) => Boolean(message.text.trim()) || message.attachments.length > 0;

let storageWarning: string | undefined;
function reflectStorage() {
  if (!localStorageState().durable) {
    storageWarning ??= toast.warning("Local storage is unavailable. Changes may be lost when you close the app.", {
      duration: Infinity,
      action: { label: t("startup.initRecovery.retry"), onClick: () => { void recoverStorage().then(reflectStorage); } },
      onDismiss: () => { storageWarning = undefined; },
    });
  } else if (storageWarning && !pendingStorageWrites()) {
    toast.dismiss(storageWarning);
    storageWarning = undefined;
  }
}

export function ComposerHost(props: ComposerHostProps) {
  cleanup(subscribeStorageState(() => untracked(reflectStorage)));
  untracked(reflectStorage);
  const IS_MOBILE = untracked(phoneSurface);
  // React's useComposerExpansion: the store's expanded input, never beside an active /btw
  // composer. Off phones it fills the column (ChatColumn); the expand_input shortcut owns the key.
  const expandedInput = select(useUIStore, (state) => state.isExpandedInput);
  const expandedComposer = () => !IS_MOBILE && !btwActive() && expandedInput();
  let composer: ComposerApi | undefined;
  const api = signal<ComposerApi | null>(null);
  const focusEditor = focusContextPanelOwner(() => composer?.focus());

  const desktopDraft = () => props.draft && !IS_MOBILE;

  // React's composer input mode: a leading "!" makes the line a shell command
  // (createComposerKeyHandler) and its send goes through session.shell (routeMessage).
  const composerMode = signal<"normal" | "shell">("normal");

  // The draft's targets (draft-target-state.ts); the project root's branch and the target's changes come from git.
  const { newDraft, target, current } = createDraftTargetState();
  const themeSystem = useHook(() => useContext(ThemeSystemContext));
  const theme = () => themeSystem()?.currentTheme ?? getDefaultTheme(colorScheme() === "dark");
  const targetDirectory = () => {
    if (!desktopDraft()) return props.directory;
    const draft = newDraft();
    // Quick worktree keeps the checkout root for the target row and bootstrap. The composer
    // loads choices and sends in the resolved session directory.
    const startDirectory = draft.bootstrapPendingDirectory ? draft.directoryOverride : null;
    return startDirectory ?? target().selectedDirectory ?? props.directory;
  };
  const guestCommands = useHook(() => {
    const directory = useComposerConfigDirectory(targetDirectory());
    const commands = useCommandsStore((state) => selectCommandsForComposer(state, directory));
    const reservedNames = useMemo(() => reservedComposerCommandNames(commands), [commands]);
    return useGuestCommands(reservedNames);
  });
  // The session's prompts and the input history, for ArrowUp and the history search (prompt-history.ts).
  const openClearances = new Map<"history" | "btw", FloatingPanelClearance>();
  const publishClearance = (panel: "history" | "btw", clearance: FloatingPanelClearance | null) => {
    if (clearance) openClearances.set(panel, clearance);
    else openClearances.delete(panel);
    const open = [...openClearances.values()];
    props.onFloatingPanelClearance?.(open.length === 0 ? null : {
      clearance: Math.max(...open.map((item) => item.clearance)),
      tailReserve: Math.max(...open.map((item) => item.tailReserve)),
    });
  };

  const row = () => (props.sessionId ? listed().items.find((item) => item.id === props.sessionId) : undefined);
  // React's session phase (useSessionActivity), which drives its Stop button (canAbort) and the
  // follow-up queue: idle while a permission or a question holds the turn, and for a turn the server
  // no longer runs (state/sync-bridge.ts reads its active sessions). The session row's own busy flag
  // comes from the session's busy/idle times, which stay "busy" after such a turn.
  const activity = useHook(() => useSessionActivity(props.sessionId ?? null, props.directory || undefined));
  const busy = () => Boolean(props.sessionId) && (activity().phase !== "idle" || props.sessionWorking?.() === true);

  // React's /btw (useBtwPanelState, useComposerSessionScope): the panel over the composer and, while
  // it is expanded, the composer writing into the fork (or into the pending question before it exists).
  const btwOn = () => props.btw === true && !props.draft && Boolean(props.sessionId);
  const btwPanel = createBtwPanelState(() => (btwOn() ? props.sessionId : null), () => props.directory, () => listed().items);
  const btwPanels = select(useBtwStore, (state) => state.byParent);
  const btwComposerId = (): string | null => {
    const id = props.sessionId;
    if (!id || !btwOn()) return null;
    const panel = btwPanel();
    return panel.pending ? btwPendingComposerKey(id) : panel.btwSessionId;
  };
  const btwActive = () => Boolean(btwComposerId()) && !btwPanel().collapsed;
  const btwVisible = () => btwOn() && btwHoldsDock(btwPanel(), permissions().length > 0 || Boolean(formDock.forms?.length));
  const btwRow = () => {
    const id = btwPanel().btwSessionId;
    return id ? listed().items.find((item) => item.id === id) : undefined;
  };
  const btwBusy = () => btwRow()?.busy === true;
  const btwDirectory = () => btwPanel().btwDirectory ?? props.directory;
  effect(() => {
    if (btwActive()) return holdActiveBtwComposer();
  });
  let btwImmediate: { key: string; text: string } | null = null;

  // React's useComposerDraftHistory: while the btw composer shows, the input history is the btw
  // composer's own (its pending key, then the fork's id, in the parent's directory) and the prompts
  // ArrowUp walks are the fork's (none before the fork exists).
  const promptHistory = createComposerPromptHistory({
    sessionId: () => props.draft ? null : btwActive() ? btwComposerId() : props.sessionId ?? null,
    transcript: () => {
      if (props.draft) return null;
      const id = btwActive() ? btwPanel().btwSessionId : props.sessionId ?? null;
      return id ? { sessionId: id, side: btwActive(), directory: (btwActive() ? btwPanel().btwDirectory : null) ?? (targetDirectory() || null) } : null;
    },
    directory: () => targetDirectory() || null, inputMode: () => btwActive() ? "normal" : composerMode(),
    composer: () => api(), onClearanceChange: (value) => publishClearance("history", value) });

  const draftDirectory = () => newDraft().target === "chat" ? NEW_CHAT_DRAFT_DIRECTORY
    : newDraft().bootstrapPendingDirectory ?? newDraft().directoryOverride ?? targetDirectory();
  const key = () => props.draft
    ? folderDraftKey(draftDirectory(), resolveWorkDraftComposerKey(newDraft()))
    : btwActive() ? sessionKey(btwComposerId() ?? "")
    : props.sessionId ? sessionKey(props.sessionId) : "";
  const starting = () => props.draft && (drafts.isSending(draftSendKey(newDraft().draftId)) || drafts.isSending(key()));
  const completedWorktree = computed(() => desktopDraft() && newDraft().bootstrapPendingDirectory ? targetDirectory() : null);
  const latestReply = createLatestReplyChoice(() => (props.draft || btwActive() ? null : props.sessionId ?? null));
  const choices = createComposerChoices(
    targetDirectory,
    () => (props.draft ? `draft:${targetDirectory()}` : props.sessionId ?? ""),
    () => {
      const session = props.draft ? undefined : row();
      return session ? { agent: session.agent ?? null, model: session.model ?? null, variant: session.variant ?? null } : null;
    },
    latestReply,
    completedWorktree,
  );
  // The agent notice's inputs, read as signals so the row follows a pick (a Tab cycle) the way React's
  // component state does; getState() reads in the row getter would never re-render it.
  const agentPromptName = select(useConfigStore, (state) => state.currentAgentName ?? null);
  const agentPick = select(useSelectionStore, (state) => (props.sessionId ? state.getSessionAgentPick(props.sessionId) : null));
  const agentSaved = select(useSelectionStore, (state) => (props.sessionId ? state.getSessionAgentSelection(props.sessionId) : null));
  const agentFollowed = select(useSelectionStore, (state) => (props.sessionId ? state.sessionFollowedAgents.get(props.sessionId) ?? null : null));
  const agentCatalogLoaded = select(useConfigStore, (state) => state.agentsLoaded);
  const agentCatalog = select(useConfigStore, (state) => state.agents ?? []);
  const agentRoutedByAuto = select(useConfigStore, (state) => state.currentProviderId === AUTO_PROVIDER_ID);
  const agentContextHydrated = select(useContextStore, (state) => state.hasHydrated);

  const completions = createComposerAutocomplete({
    directory: targetDirectory,
    sessionId: () => props.sessionId,
    api,
    runCommand: (command) => {
      const id = props.sessionId;
      if (command.name !== "btw" || !id || !btwOn()) return false;
      return openBtw(id, "", drafts.draft(key()).attachments, true);
    },
  });
  const sessionEntries = (): SessionEntry[] =>
    listed().items.filter((item) => item.archived == null && item.id !== props.sessionId).map((item) => ({ id: item.id, title: item.title }));
  const agentEntries = choices.agents;

  const activeDefaultsDirectory = select(useConfigStore, (state) => state.activeDirectoryKey);
  const defaultsCatalogReady = select(useConfigStore, (state) =>
    state.providersLoaded && state.agentsLoaded && state.settingsDefaultsLoaded);
  const chatsRoot = signal(getChatsRoot());
  if (props.draft) cleanup(subscribeChatsRoot(() => chatsRoot.set(getChatsRoot())));
  const defaultsDraftId = computed(() => newDraft().open ? newDraft().draftId : null);
  const draftDefaultsDirectory = computed(() => {
    if (!props.draft || !defaultsDraftId()) return null;
    // Preparing a folder for Files leaves the Chats catalog and its editable picks in place.
    const directory = normalizePath(newDraft().target === "chat" ? chatsRoot() : targetDirectory());
    return directory && directory === activeDefaultsDirectory() ? directory : null;
  });
  const defaultsHydration = signal<"pending" | "applied" | "failed">("pending");
  const draftDefaultsPending = () => defaultsCatalogReady() && draftDefaultsDirectory() !== null && defaultsHydration() === "pending";
  effect(() => {
    const directory = draftDefaultsDirectory();
    const draftId = defaultsDraftId();
    defaultsHydration.set("pending");
    if (!directory || !draftId || !defaultsCatalogReady()) return;
    let current = true;
    const ownsTarget = () => current && draftDefaultsDirectory() === directory && defaultsDraftId() === draftId;
    void hydrateDraftDefaults(directory, ownsTarget).then((applied) => {
      if (ownsTarget()) defaultsHydration.set(applied ? "applied" : "failed");
    });
    return () => { current = false; };
  });

  // Send, Enter and the starters wait for a model the catalog holds (choices.modelReady), as
  // React's submit refuses a message without one.
  const blocked = () => {
    if (!choices.modelReady()) return true;
    if (props.draft) {
      const directory = targetDirectory();
      const worktree = completedWorktree();
      return (directory === "" && newDraft().target !== "chat") || starting() || draftDefaultsPending() ||
        (worktree !== null && choices.worktreeCatalog(worktree) === "waiting");
    }
    const id = props.sessionId;
    if (id && btwActive()) {
      const panel = btwPanel();
      return panel.creating || Boolean(btwPanels()[id]?.pendingSend) || btwBusy() || drafts.isSending(key());
    }
    return !id || busy() || drafts.isSending(key());
  };

  const show = (id: string) => {
    if (key() !== id) return;
    composer?.setDraft(drafts.draft(id));
    composer?.setNotice(drafts.error(id));
    // React's immediateBtwSubmitRef: `/btw <question>` sends the question once its composer shows it.
    const immediate = btwImmediate;
    btwImmediate = null;
    if (immediate && immediate.key === id && btwActive()) {
      queueMicrotask(() => {
        if (key() === id && !blocked()) composer?.send();
      });
    }
  };

  const chatDraftId = computed(() => props.draft && newDraft().target === "chat" ? defaultsDraftId() : null);
  const prepareTypedChat = (text: string) => {
    if (chatDraftId() === null || !text.trim() || starting() || isChatActionUnavailable()) return;
    // A failed background preparation does not block editing. Send can retry and report the error.
    void useSessionUIStore.getState().prepareChatDraftDirectory().catch(noop);
  };

  let shown: { id: string; draftId: number | null; runtimeKey: string; directory: string } | null = null;
  effect(() => {
    const id = key();
    const draftId = props.draft ? defaultsDraftId() : null;
    const chat = chatDraftId() !== null;
    const runtimeKey = getRuntimeKey();
    const directory = props.draft ? draftDirectory() : targetDirectory();
    const session = props.draft ? resolveWorkDraftComposerKey(newDraft()) : btwActive() ? btwComposerId() : props.sessionId ?? null;
    const previous = shown;
    shown = { id, draftId, runtimeKey, directory };
    untracked(() => {
      if (previous) drafts.flush(previous.id);
      drafts.bind(id, createChatDraftIdentity(runtimeKey, directory, session));
      if (previous?.id !== id || previous.directory !== directory) {
        composerMode.set("normal");
        if (id !== "") drafts.move("", id);
        if (previous && draftId !== null && previous.draftId === draftId && previous.runtimeKey === runtimeKey) {
          drafts.move(previous.id, id);
          if (previous.directory && directory) {
            moveComposerContext(
              { directory: previous.directory, sessionKey: "draft" },
              { directory, sessionKey: "draft" },
              runtimeKey,
            );
          }
        }
        composer?.resetDraft();
        show(id);
      }
      if (chat) prepareTypedChat(drafts.draft(id).text);
    });
  });
  cleanup(drafts.onDelete((id) => { if (id === shown?.id) show(id); }));
  const flushShown = () => {
    if (shown) drafts.flush(shown.id);
    flushDeferredStorage();
  };
  const visibilityChanged = () => {
    if (document.hidden) flushShown();
    else if (!localStorageState().durable) void recoverStorage();
  };
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", visibilityChanged);
    document.addEventListener("freeze", flushShown);
    cleanup(() => {
      document.removeEventListener("visibilitychange", visibilityChanged);
      document.removeEventListener("freeze", flushShown);
    });
  }
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", flushShown);
    window.addEventListener("openchamber:flush-persisted-state", flushShown);
    cleanup(() => {
      window.removeEventListener("pagehide", flushShown);
      window.removeEventListener("openchamber:flush-persisted-state", flushShown);
    });
  }
  cleanup(flushShown);
  const sendError = computed(() => drafts.error(key()));
  effect(() => {
    if (sendError() !== null) untracked(() => show(key()));
  });

  const guestRouteFor = (text: string) => IS_MOBILE || btwActive()
    ? null : routeGuestSlashCommand(text, composerMode(), guestCommands());
  const guestSendHeld = () => props.draft
    ? starting() || (!targetDirectory() && newDraft().target !== "chat")
    : !props.sessionId || drafts.isSending(key());

  let mounted = true;
  cleanup(() => { mounted = false; });

  const submitGuest = (message: ComposerMessage, route: GuestCommandRoute) => {
    if (guestSendHeld()) return false;
    if (useAuthSessionStore.getState().state !== "ok") {
      toast.error(translateUi("sessionAuth.expired.sendBlocked"));
      return false;
    }
    const draftKey = key();
    const draftId = props.draft ? newDraft().draftId : null;
    const sendKey = draftId === null ? draftKey : draftSendKey(draftId);
    const target = referenceTarget();
    const sameRuntime = captureRuntimeInstance();
    const token = drafts.sent(draftKey, sendKey);
    if (token === null) return false;
    promptHistory.panel.onClose("blur");
    const stillOwnsDraft = () => draftId === null || (newDraft().open && newDraft().draftId === draftId);
    const resultKey = () => draftId === null ? draftKey : key();
    const refresh = () => {
      if (mounted && sameRuntime() && key() === resultKey()) show(resultKey());
    };
    const restore = () => {
      if (!stillOwnsDraft()) return;
      drafts.restore(sameRuntime() ? resultKey() : draftKey, message, token, sendKey);
      refresh();
    };
    void runGuestCommand(route).catch((error: unknown) => ({
      ok: false as const, reason: "error" as const, message: failure(error),
    })).then((outcome) => {
      if (!sameRuntime()) {
        restore();
        return;
      }
      if (!stillOwnsDraft()) return;
      if (outcome.ok && outcome.item) {
        const issue = outcome.item;
        const reference: ComposerReference = {
          kind: "guest",
          providerId: issue.providerId,
          id: issue.id,
          title: issue.title,
          url: issue.url,
          contextText: guestAttachContextText(issue),
          thread: issue.kind === "pull" ? "pull" : "issue",
          author: issue.author,
          head: issue.branches?.head,
          base: issue.branches?.base,
          data: issue.data,
        };
        const destination = draftId === null ? target : referenceTarget();
        useLinkedReferenceDrafts.getState().set(withComposerReferences(readLinkedReferences(destination), [reference]), destination);
        const current = drafts.draft(resultKey());
        const link = referencesLinkedIn(current.text, [reference]).length === 0 ? referenceTextLink(reference) : "";
        drafts.restore(resultKey(), { text: withMissingCitations(link, message.attachments), attachments: message.attachments }, token, sendKey);
        useGuestDialogStore.getState().close();
        refresh();
      } else {
        restore();
        if (outcome.ok) toast.info(t("chat.chatInput.toast.guestCommandNothing", { name: route.entry.guestName }));
        else toast.error(outcome.reason === "error"
          ? t("chat.chatInput.toast.guestCommandFailed", { command: route.entry.command.name, reason: outcome.message })
          : t("chat.chatInput.toast.guestCommandUnavailable", { name: route.entry.guestName }));
      }
    }).finally(() => drafts.settled(sendKey, token));
    return true;
  };

  const start = (message: ComposerMessage) => {
    const shellSend = untracked(composerMode) === "shell";
    const agentNames = snapshot(useConfigStore).agents.map((agent) => agent.name);
    const directory = targetDirectory();
    const sentDraft = snapshot(useSessionUIStore).newSessionDraft;
    const draftKey = key();
    const sendKey = draftSendKey(sentDraft.draftId);
    const pendingWorktree = sentDraft.pendingWorktreeRequestId ?? null;
    const completedDirectory = completedWorktree();
    const automaticPicksReady = !draftDefaultsDirectory() || defaultsHydration() === "applied";
    const picks = pendingWorktree ? null
      : !automaticPicksReady && (!completedDirectory || defaultsCatalogReady()) ? explicitDraftPicks()
        : completedDirectory ? choices.worktreePicks(completedDirectory) : choices.picks(null);
    const token = drafts.sent(draftKey, sendKey);
    if (token === null) return false;
    const draftTarget = untracked(inlineTarget);
    const sentReferenceTarget = untracked(referenceTarget);
    const context = takeComposerContext(draftTarget, sentReferenceTarget, shellSend ? "" : message.text);
    const sameRuntime = captureRuntimeInstance();
    const base = getRuntimeApiBaseUrl();
    const goal = takeArmedGoal(message.text, () => sameRuntime() && getRuntimeApiBaseUrl() === base);
    const stillOwnsDraft = () => {
      const current = useSessionUIStore.getState().newSessionDraft;
      return sameRuntime() && current.open && current.draftId === sentDraft.draftId;
    };
    const movePendingDraft = (destination: InlineCommentDraftTarget) => {
      moveComposerContext(draftTarget, destination, context.runtimeKey);
      useLinkedReferenceDrafts.getState().move(sentReferenceTarget, createChatDraftIdentity(context.runtimeKey, destination.directory, destination.sessionKey));
      const destinationKey = sessionKey(destination.sessionKey, context.runtimeKey);
      drafts.bind(destinationKey, createChatDraftIdentity(context.runtimeKey, destination.directory, destination.sessionKey));
      drafts.move(draftKey, destinationKey);
    };
    const openCreated = (id: string, resolved: string) => {
      Data.openSession(id);
      props.onSent?.({ sessionId: id, started: true, directory: resolved });
    };
    const worktreeDirectory = async (): Promise<string> => {
      if (!pendingWorktree) return directory;
      noteDraftSendWaiting(pendingWorktree, true);
      try {
        const created = await waitForPendingDraftWorktreeRequest(pendingWorktree);
        if (sameRuntime()) useSessionUIStore.getState().resolvePendingDraftWorktreeTarget(pendingWorktree, created);
        return created;
      } finally {
        noteDraftSendWaiting(pendingWorktree, false);
      }
    };
    // Adopt the draft's folder before session creation so closing the draft cannot delete it.
    let preparedChat: { directory: string; cleanup: (directory: string) => Promise<void> } | null = null;
    let creating = false;
    let created: { id: string; directory: string } | null = null;
    // The worktree wait registers at once, as before: a pending Quick worktree that finishes while
    // the attachments convert must still be found.
    const worktree = worktreeDirectory();
    // A rejection is handled where it is awaited; this only keeps it from going unhandled early.
    worktree.catch(() => undefined);
    const startDirectory = async (): Promise<string> => {
      const resolved = await worktree;
      if (!sameRuntime()) throw new Error();
      if (sentDraft.target !== "chat") return resolved;
      const cleanupChat = await captureChatDirectoryCleanup(context.runtimeKey);
      if (!stillOwnsDraft() || useSessionUIStore.getState().newSessionDraft.target !== "chat") throw new Error();
      const chatDirectory = await useSessionUIStore.getState().prepareChatDraftDirectory();
      const current = useSessionUIStore.getState().newSessionDraft;
      if (!stillOwnsDraft() || !chatDirectory || current.preparedChatDirectory !== chatDirectory) throw new Error();
      useSessionUIStore.setState({ newSessionDraft: { ...current, preparedChatDirectory: null } });
      preparedChat = { directory: chatDirectory, cleanup: cleanupChat };
      return chatDirectory;
    };
    // Finish converting attachments before taking the folder away from the draft.
    void Promise.all(message.attachments.map(promptAttachment))
      .then(async (files) => {
        if (!shellSend) {
          const mentionDirectory = await worktree;
          const assertRuntime = () => {
            if (!sameRuntime() || getRuntimeApiBaseUrl() !== base) throw new Error("Runtime changed before sending");
          };
          files.push(...await prepareMentionAttachments(message, mentionDirectory, agentNames, assertRuntime));
        }
        return { files, resolved: await startDirectory() };
      })
      .then(async ({ files, resolved }) => {
        if (!sameRuntime()) throw new Error();
        const selection = picks ?? await pendingWorktreePicks(resolved, () => stillOwnsDraft() && targetDirectory() === resolved);
        if (!sameRuntime()) throw new Error();
        const metadata = withDraftPermissionMode(draftSessionMetadata(sentDraft), traitsOf(resolved).isolated, sentDraft.permissionMode);
        creating = true;
        const { id } = await opencodeClient.createSession({ metadata }, resolved);
        created = { id, directory: resolved };
        if (!sameRuntime()) throw new Error();
        Data.registerSession(id, resolved);
        if (!shellSend) promptHistory.record(context.runtimeKey, id, resolved, message.text, message.attachments);
        await deliverWithContext({
          context,
          sessionId: id,
          directory: resolved,
          prompt: async () => {
            if (!sameRuntime() || getRuntimeApiBaseUrl() !== base) throw new Error();
            if (shellSend) {
              await opencodeClient.shellSession({ runtimeKey: context.runtimeKey, sessionId: id, directory: resolved, command: message.text });
              if (sameRuntime()) composerMode.set("normal");
              return undefined;
            }
            if (goal) await goal.save(id, resolved);
            if (!sameRuntime() || getRuntimeApiBaseUrl() !== base) throw new Error();
            const current = () => sameRuntime() && getRuntimeApiBaseUrl() === base;
            const sent = await sendSlashCommand({ runtimeKey: context.runtimeKey, isCurrent: current, sessionId: id, directory: resolved, text: message.text, files, agent: selection.agent, model: selection.model, variant: selection.variant, synthetic: goal?.synthetic ?? null });
            if (sent) return undefined;
            if (!current()) throw new Error();
            return Data.prompt(id, message.text, files, selection.agent, selection.model, selection.variant, goal?.synthetic ?? null);
          },
        });
        return { id, resolved };
      })
      .then(({ id, resolved }) => {
        drafts.settled(sendKey, token);
        if (!stillOwnsDraft()) return;
        movePendingDraft({ directory: resolved, sessionKey: id });
        openCreated(id, resolved);
      })
      .catch((error: unknown) => {
        goal?.restore();
        const orphan = preparedChat;
        if (!created && orphan) {
          const cleanup = !creating ? orphan.cleanup(orphan.directory)
            : sameRuntime() ? opencodeClient.listSessions(orphan.directory)
              .then((sessions) => sessions.length === 0 && sameRuntime() ? orphan.cleanup(orphan.directory) : undefined)
              : undefined;
          void cleanup?.catch((cleanupError: unknown) => console.warn("[composer] prepared chat folder left in place", cleanupError));
        }
        if (created) {
          const createdTarget = { directory: created.directory, sessionKey: created.id };
          const ownsDraft = stillOwnsDraft();
          if (ownsDraft) movePendingDraft(createdTarget);
          const createdKey = sessionKey(created.id, context.runtimeKey);
          drafts.bind(createdKey, createChatDraftIdentity(context.runtimeKey, created.directory, created.id));
          const restored = drafts.failed(createdKey, message, failure(error), token, sendKey);
          if (!restored) return;
          context.restore(createdTarget, !hasMessage(restored));
          if (ownsDraft) openCreated(created.id, created.directory);
          return;
        }
        const restored = drafts.failed(draftKey, message, failure(error), token, sendKey);
        if (restored) context.restore(null, !hasMessage(restored));
      })
      .finally(() => drafts.settled(sendKey, token));
    return true;
  };

  // React's routeMessage in shell mode sends the line to session.shell instead of the model and
  // leaves shell mode (useComposerSessionLifecycle), with the same draft bookkeeping as a prompt.
  const promptShell = (id: string, message: ComposerMessage) => {
    const sendKey = sessionKey(id);
    const token = drafts.sent(sendKey);
    if (token === null) return false;
    const directory = props.directory;
    const sameRuntime = captureRuntimeInstance();
    const base = getRuntimeApiBaseUrl();
    const assertRuntime = () => {
      if (!sameRuntime() || getRuntimeApiBaseUrl() !== base) throw new Error("Runtime changed before sending");
    };
    void waitForPendingRevert(id, directory)
      .then(async () => {
        assertRuntime();
        await opencodeClient.shellSession({ runtimeKey: getRuntimeKey(), sessionId: id, directory: directory || null, command: message.text });
        assertRuntime();
      })
      .then(() => {
        composerMode.set("normal");
        props.onSent?.({ sessionId: id, started: false, directory });
      })
      .catch((error: unknown) => {
        const restored = drafts.failed(sendKey, message, failure(error), token);
        if (restored) composerMode.set("normal");
      })
      .finally(() => drafts.settled(sendKey, token));
    return true;
  };

  const prompt = (id: string, message: ComposerMessage) => {
    if (untracked(composerMode) === "shell") return promptShell(id, message);
    const agentNames = snapshot(useConfigStore).agents.map((agent) => agent.name);
    const sendKey = sessionKey(id);
    const token = drafts.sent(sendKey);
    if (token === null) return false;
    const picks = choices.picks(id);
    const directory = props.directory;
    const context = takeComposerContext(untracked(inlineTarget), untracked(referenceTarget), message.text);
    const sameRuntime = captureRuntimeInstance();
    const base = getRuntimeApiBaseUrl();
    const goal = takeArmedGoal(message.text, () => sameRuntime() && getRuntimeApiBaseUrl() === base);
    const assertRuntime = () => {
      if (!sameRuntime() || getRuntimeApiBaseUrl() !== base) throw new Error("Runtime changed before sending");
    };
    void Promise.all(message.attachments.map(promptAttachment))
      .then(async (files) => {
        assertRuntime();
        await waitForPendingRevert(id, directory);
        assertRuntime();
        files.push(...await prepareMentionAttachments(message, directory, agentNames, assertRuntime));
        assertRuntime();
        promptHistory.record(context.runtimeKey, id, directory, message.text, message.attachments);
        return deliverWithContext({
          context,
          sessionId: id,
          directory: directory || null,
          prompt: async () => {
            assertRuntime();
            if (goal) await goal.save(id, directory);
            assertRuntime();
            const sent = await sendSlashCommand({
              runtimeKey: context.runtimeKey,
              isCurrent: () => sameRuntime() && getRuntimeApiBaseUrl() === base,
              sessionId: id, directory: directory || null, text: message.text, files, agent: picks.agent, model: picks.model, variant: picks.variant,
              synthetic: goal?.synthetic ?? null,
            });
            if (sent) return undefined;
            assertRuntime();
            return Data.prompt(id, message.text, files, picks.agent, picks.model, picks.variant, goal?.synthetic ?? null);
          },
        });
      })
      .then(() => {
        choices.sent(id, picks.revision);
        props.onSent?.({ sessionId: id, started: false, directory });
      })
      .catch((error: unknown) => {
        goal?.restore();
        const restored = drafts.failed(sendKey, message, failure(error), token);
        if (restored) context.restore(null, !hasMessage(restored));
      })
      .finally(() => drafts.settled(sendKey, token));
    return true;
  };

  // React's effectiveBtwSelection (useComposerSelection): the btw composer's own pick, else Plan (or
  // the first primary agent) with the composer's model and effort.
  const configAgents = select(useConfigStore, (state) => state.agents);
  const configProviders = select(useConfigStore, (state) => state.providers);
  const currentProviderId = select(useConfigStore, (state) => state.currentProviderId);
  const currentModelId = select(useConfigStore, (state) => state.currentModelId);
  const currentVariant = select(useConfigStore, (state) => state.currentVariant);
  const currentVariantSelection = select(useConfigStore, (state) => state.currentVariantSelection);
  const autoReady = select(useRoutingStore, selectAutoReady);
  const savedModels = select(useSelectionStore, (state) => state.sessionModelSelections);
  const savedAgents = select(useSelectionStore, (state) => state.sessionAgentSelections);
  const savedVariants = select(useSelectionStore, (state) => state.agentModelVariantSelections);
  const btwSelection = computed(() => {
    const id = btwComposerId();
    const savedModel = id ? savedModels().get(id) ?? null : null;
    const savedAgent = id ? savedAgents().get(id) ?? null : null;
    // Tracked, as React's useSelectionStore selector re-renders on it; resolveBtwSelection uses it
    // only beside a saved model, as React's does.
    savedVariants();
    const savedVariant = id && savedAgent && savedModel
      ? untracked(() => useSelectionStore.getState().getAgentModelVariantForSession(id, savedAgent, savedModel.providerId, savedModel.modelId))
      : undefined;
    const providerId = currentProviderId();
    const modelId = currentModelId();
    const variantSelection = currentVariantSelection();
    return resolveBtwSelection({
      agents: configAgents(),
      savedAgent,
      savedModel,
      savedVariant,
      composerModel: providerId && modelId ? { providerId, modelId } : null,
      composerVariant: variantSelection.override === null ? null : variantSelection.override ?? currentVariant(),
      isModelAvailable: btwModelAvailability(configProviders(), autoReady()),
    });
  });
  const btwPicks = (): BtwPicks => {
    const selection = untracked(btwSelection);
    return { agent: selection.agent ?? null, model: splitPick(selection.model), variant: selection.variant ?? null };
  };

  // React's /btw handoff (useComposerSubmission): what was typed after the command goes to the btw
  // composer, the main draft empties, and the panel opens (or expands); a question sends at once.
  const openBtw = (parentId: string, argument: string, attachments: ComposerMessage["attachments"], clearEditor: boolean) => {
    const targetKey = sessionKey(btwPanel().btwSessionId ?? btwPendingComposerKey(parentId));
    const currentKey = key();
    const handoff = btwActive() ? argument : argument || null;
    const target = drafts.draft(targetKey);
    if (targetKey !== currentKey) {
      drafts.edit(targetKey, handoff ?? target.text, [...target.attachments, ...attachments]);
      drafts.edit(currentKey, "", []);
      drafts.flush(currentKey);
      drafts.flush(targetKey);
    } else {
      drafts.edit(targetKey, handoff ?? "", attachments);
    }
    btwImmediate = argument ? { key: targetKey, text: argument } : null;
    const hasFork = btwPanel().btwSessionId !== null;
    queueMicrotask(() => {
      if (clearEditor) composer?.resetDraft();
      useBtwStore.getState().setPanelState(parentId, hasFork ? { collapsed: false } : { pending: true, creating: false, collapsed: false });
      if (key() === targetKey) show(targetKey);
    });
    return true;
  };

  // React's handleExitBtw: Escape or the cancel button drops a question not yet sent (its draft,
  // comments and picks), and collapses a running side conversation.
  const exitBtw = () => {
    const id = props.sessionId;
    if (!id) return;
    btwImmediate = null;
    const panels = useBtwStore.getState();
    const pending = panels.byParent[id];
    if (pending?.pending && !pending.creating && !btwPanel().btwSessionId) {
      const pendingId = btwPendingComposerKey(id);
      drafts.edit(sessionKey(pendingId), "", []);
      useInlineCommentDraftStore.getState().clearDrafts({ directory: props.directory, sessionKey: pendingId });
      useSelectionStore.getState().clearSessionSelections(pendingId);
      useInputStore.getState().consumePendingBtwComposerRequest(id);
      panels.clearPanelState(id);
      return;
    }
    // The panel's Escape and the composer footer's can both take one key: once nothing is open
    // (the question just cancelled), there is nothing to collapse.
    if (!pending?.pending && !pending?.creating && !btwPanel().btwSessionId) return;
    panels.setPanelState(id, { collapsed: true });
  };

  // A send while the btw composer shows: into the fork with React's boundary note, or, before the
  // fork exists, React's startBtwSession with the question.
  const sendBtw = (parentId: string, message: ComposerMessage) => {
    const panel = btwPanel();
    const sendKey = key();
    const runtimeKey = getRuntimeKey();
    const picks = btwPicks();
    const context = takeComposerContext(untracked(inlineTarget));
    const notes = context.parts.filter((part) => part.text.trim()).map((part) => ({ text: part.text, metadata: toJsonRecord(part.metadata) }));
    if (panel.pending) {
      const panels = useBtwStore.getState();
      if (panel.creating || panels.byParent[parentId]?.pendingSend) return false;
      const token = drafts.sent(sendKey);
      if (token === null) return false;
      const sendToken = Symbol("btw-send");
      panels.setPanelState(parentId, { pendingSend: sendToken });
      const owns = () => useBtwStore.getState().byParent[parentId]?.pendingSend === sendToken;
      const pendingId = btwPendingComposerKey(parentId);
      const directory = props.directory;
      void Promise.all(message.attachments.map(promptAttachment))
        .then((files) => btwActions.start({
          parentSessionId: parentId,
          runtimeKey,
          question: message.text,
          directory,
          files,
          picks,
          context: notes,
          permissionMode: useBtwStore.getState().byParent[parentId]?.pendingPermissionMode,
        }))
        .then(({ session, boundaryMessageID }) => {
          drafts.settled(sendKey, token);
          if (!owns()) return;
          if (getRuntimeKey() !== runtimeKey) {
            useBtwStore.getState().clearPanelState(parentId);
            return;
          }
          const forkDirectory = session.directory || directory;
          promptHistory.record(runtimeKey, session.id, forkDirectory, message.text, message.attachments);
          noteStartedFork({ parentSessionId: parentId, id: session.id, directory: forkDirectory, boundaryMessageID });
          drafts.move(sendKey, sessionKey(session.id));
          moveComposerContext({ directory, sessionKey: pendingId }, { directory: forkDirectory, sessionKey: session.id }, runtimeKey);
          useBtwStore.getState().setPanelState(parentId, { pending: false, creating: false, pendingSend: undefined });
          useSelectionStore.getState().clearSessionSelections(pendingId);
        })
        .catch((error: unknown) => {
          if (!owns()) {
            drafts.settled(sendKey, token);
            return;
          }
          useBtwStore.getState().setPanelState(parentId, { pending: true, creating: false, collapsed: false, pendingSend: undefined });
          const restored = drafts.failed(sendKey, message, btwFailure(error), token);
          if (restored) {
            drafts.edit(sendKey, restored.text, restored.attachments);
            context.restore(null, !hasMessage(restored));
            show(sendKey);
          }
          toast.error(btwFailure(error));
        });
      return true;
    }
    const forkId = panel.btwSessionId;
    if (!forkId) return false;
    const token = drafts.sent(sendKey);
    if (token === null) return false;
    const directory = btwDirectory();
    void Promise.all(message.attachments.map(promptAttachment))
      .then((files) => {
        // React's send appends the message to the fork's input history before it sends, once it
        // checked the send's runtime: after a server switch neither the history nor the send happens.
        if (getRuntimeKey() !== runtimeKey) throw new Error("runtime changed");
        promptHistory.record(runtimeKey, forkId, directory, message.text, message.attachments);
        return files;
      })
      .then((files) => btwActions.sendInto({
        runtimeKey,
        sessionId: forkId,
        directory,
        notes: [{ text: BTW_BOUNDARY_INSTRUCTION }, ...notes],
        text: message.text,
        files,
        picks,
      }))
      .catch((error: unknown) => {
        const restored = drafts.failed(sendKey, message, failure(error), token);
        if (restored) context.restore(null, !hasMessage(restored));
      })
      .finally(() => drafts.settled(sendKey, token));
    return true;
  };

  // A side conversation's panel and its fork end with the parent: switching sessions collapses
  // nothing (React keeps each parent's panel state), and a destroyed or promoted fork forgets the
  // fork this composer started.
  const destroyFork = (ref: { parentSessionId: string; btwSessionId: string; directory: string }) => {
    forgetStartedFork(ref.parentSessionId);
    return btwActions.destroy(ref);
  };
  const promoteFork = (ref: { parentSessionId: string; btwSessionId: string; directory: string }) => {
    forgetStartedFork(ref.parentSessionId);
    return btwActions.promote(ref);
  };

  // The owner's directory seeds the draft's target only when that directory changes, and never
  // over a folder the draft opened with (a project picked from the sidebar): picking a project,
  // a worktree or Chat in the draft must not be undone by the owner's directory.
  let seeded: string | null = null;
  effect(() => {
    if (!desktopDraft()) {
      seeded = null;
      return;
    }
    const directory = props.directory;
    if (directory === seeded) return;
    const opening = seeded === null;
    seeded = directory;
    untracked(() => {
      if (opening && draftHoldsTarget(useSessionUIStore.getState().newSessionDraft)) return;
      seedDraftDirectory(current(), directory);
    });
  });
  const announce = (changed: boolean) => {
    if (changed) props.onDirectoryChange?.(current().selectedDirectory);
  };

  const rootBranch = signal<RootBranch>(null);
  const dirtyDirectory = signal<string | null>(null);
  effect(() => {
    const path = props.draft ? target().selectedProjectPath : null;
    const git = getRegisteredRuntimeAPIs()?.git;
    rootBranch.set(null);
    if (!path || !git) return;
    let live = true;
    void git.getGitStatus(path)
      .then((status) => {
        const branch = status.current?.trim() ?? "";
        if (live && branch) rootBranch.set({ path, branch });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  });
  effect(() => {
    const directory = props.draft ? target().selectedDirectory : null;
    const git = getRegisteredRuntimeAPIs()?.git;
    dirtyDirectory.set(null);
    if (!directory || !git) return;
    let live = true;
    void git.getGitStatus(directory)
      .then((status) => {
        if (live && (status.files?.length ?? 0) > 0) dirtyDirectory.set(directory);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  });

  const orderedProjects = useHook(() => useProjectsInSidebarOrder(target().projects, props.draft));
  const shortcutOverrides = select(useUIStore, (state) => state.shortcutOverrides);
  const shortcut = (action: string) => formatShortcutForDisplay(getEffectiveShortcutCombo(action, shortcutOverrides()), "");
  const dictation = createComposerDictationTrigger({ isVSCode: false, shortcut: () => shortcut("toggle_dictation") });
  const permission = createPermissionControl({
    sessionId: () => props.sessionId,
    draft: () => props.draft,
    directory: targetDirectory,
    rows: () => listed().items,
    btw: () => (btwActive() && props.sessionId ? { parentId: props.sessionId, forkId: btwPanel().btwSessionId } : null),
  });

  const mobileDraftPicker = signal<DraftPicker | null>(null);
  const draftTargets = () => {
    const shown = target();
    const root = rootBranch();
    const rootValue = root && root.path === shown.selectedProjectPath ? normalizePath(root.path) : null;
    const rootOption = root && rootValue ? { value: rootValue, label: root.branch } : null;
    const branchItems = rootOption ? [rootOption, ...shown.branchItems.filter((item) => item.value !== rootOption.value)] : shown.branchItems;
    const selected = shown.selectedDirectory ?? branchItems[0]?.value ?? null;
    const selectedItem = selected ? branchItems.find((item) => item.value === selected) : undefined;
    return {
      projects: orderedProjects(),
      selectedProject: shown.selectedProject,
      selectedDirectory: shown.selectedDirectory,
      selectedBranchLabel: selectedItem?.label ?? shown.selectedBranchLabel,
      selectedBranchIsKnown: !shown.selectedDirectory || Boolean(selectedItem),
      hasUncommittedChanges: dirtyDirectory() !== null && dirtyDirectory() === shown.selectedDirectory,
      projectRootBranchOption: rootOption,
      worktreeBranchOptions: shown.worktreeBranchOptions,
      spaceBranchOptions: NO_OPTIONS,
      machineBranchOptions: NO_OPTIONS,
      branchItems,
      showBranchSelector: Boolean(rootOption) || shown.worktreeBranchOptions.length > 0,
      onProjectChange: (projectId: string) => announce(selectDraftProject(current(), projectId)),
      onDirectoryChange: (directory: string) => announce(selectDraftDirectory(current(), directory)),
      theme: theme(),
      projectDisplayLabel: getProjectDisplayLabel,
      onCreateQuickWorktree: () => {
        void createDraftQuickWorktree();
      },
      shortcuts: {
        projectPicker: shortcut("open_draft_project_picker"),
        worktreePicker: shortcut("open_draft_worktree_picker"),
        addProject: shortcut("add_project"),
        newLead: shortcut("new_lead"),
      },
      showSelectors: true,
      exiting: false,
      presentationClassName: "",
      onOpenPicker: (picker: DraftPicker) => mobileDraftPicker.set(picker),
    };
  };

  const heading = useHook(() => useDraftHeading(target().projectLabel));

  // A starter chip sends its command ahead of the typed draft, with the draft's attachments, through
  // the editor's own send (React's submitPresetPrompt), so the draft is taken and restored as any send.
  // A text another surface puts in the editor is the draft's, as typing it would be.
  const setEditorText = (editor: ComposerApi, text: string) => {
    editor.setText(text);
    const id = key();
    drafts.edit(id, text, drafts.draft(id).attachments);
    prepareTypedChat(text);
  };

  // React's TextSelectionMenu "Ask" (requestBtwComposer): open the btw composer, then put the quote in it.
  const btwRequest = select(useInputStore, (state) => state.pendingBtwComposerRequest);
  effect(() => {
    const request = btwRequest();
    const id = props.sessionId;
    const editor = api();
    const active = btwActive();
    key();
    if (!request || !id || !btwOn() || request.parentSessionId !== id || !editor) return;
    untracked(() => {
      if (!active) {
        useBtwStore.getState().setPanelState(id, btwPanel().btwSessionId ? { collapsed: false } : { pending: true, collapsed: false });
        return;
      }
      const consumed = useInputStore.getState().consumePendingBtwComposerRequest(id);
      if (!consumed) return;
      const current = editor.text();
      setEditorText(editor, current && current !== consumed.text ? `${current}\n\n${consumed.text}` : consumed.text);
      queueMicrotask(() => editor.focus());
    });
  });

  const modelControlsProps = createModelPickerHost(
    { sessionId: () => props.sessionId, focusInput: () => composer?.focus() },
    choices.controls(() => props.sessionId),
  );
  const mobilePanel = signal<MobileControlsPanel>(null);
  const tablet = useHook(() => useTabletLayout());
  const mobileShell = IS_MOBILE ? createMobileComposerShell({
    alwaysExpanded: () => tablet().enabled && !tablet().roomyForOnePanel,
    draftKey: () => props.sessionId ?? `draft:${props.directory}`,
    overlayOpen: () => false,
    holdOpen: () => false,
    focusEditor: () => composer?.focus(),
    exitFullscreen: () => composer?.collapseFullscreen(),
  }) : undefined;
  Object.defineProperties(modelControlsProps, {
    isMobile: { value: IS_MOBILE, enumerable: true },
    mobilePanel: { get: () => mobilePanel(), enumerable: true },
    onMobilePanelChange: { value: (panel: MobileControlsPanel) => mobilePanel.set(panel), enumerable: true },
  });
  const cycleAgent = (direction: 1 | -1 = 1) => {
    const config = useConfigStore.getState();
    if (isAutoModel(config.currentProviderId, config.currentModelId)) return;
    const next = getCycledPrimaryAgentName(modelControlsProps.agents ?? [], modelControlsProps.currentAgentName ?? config.currentAgentName, direction, useUIStore.getState().favoriteAgents);
    if (next) modelControlsProps.onSelectAgent?.(next);
  };
  const mobileModelAgentRow = () => (
    <View testID="composer-mobile-row" class="flex-row items-center justify-between gap-x-2 px-3.5 pb-2 pt-0.5">
      {btwActive() ? (
        <ModelControls sessionId={btwComposerId()} selection={btwSelection()} rememberVariantPicks={false}
          agentColor={modelControlsProps.agentColor} restingAgentColor={modelControlsProps.restingAgentColor} />
      ) : (
        <>
          <View class="min-w-0 shrink flex-row items-center gap-0.5">
            <MobileModelButton testID="composer-mobile-model" onOpenModel={() => mobilePanel.set("model")} className="min-w-0 px-0" />
            <MobileEffortButton onCycleThinking={() => { if (cycleThinkingVariant(props.sessionId)) markOutsideComposerPick(props.sessionId); }} onOpenThinking={() => mobilePanel.set("variant")} />
          </View>
          <MobileAgentButton onOpenAgentPanel={() => mobilePanel.set("agent")} onCycleAgent={cycleAgent} restingAgentColor={modelControlsProps.restingAgentColor} className="shrink-0 px-0" />
        </>
      )}
    </View>
  );
  const parallelRun = createParallelRun({
    enabled: !IS_MOBILE,
    draftOpen: () => props.draft && newDraft().open && newDraft().target !== "chat",
    projectId: () => newDraft().selectedProjectId ?? null,
    editor: api,
    setText: setEditorText,
    clear: (editor) => {
      editor.resetDraft();
      drafts.edit(key(), "", []);
    },
    reportFailure: (error) => toast.error(failure(error)),
  });

  const submitPreset = (text: string, type: "command" | "skill") => {
    const editor = composer;
    if (!editor) return;
    const typed = editor.text().trim();
    const preset = typed ? `${text}${type === "command" ? " " : "\n"}${typed}` : text;
    setEditorText(editor, preset);
    if (!blocked()) editor.send();
  };
  const startStarter = (starter: ResolvedStarter) => submitPreset(starter.submitText, starter.ref.type);

  // What other surfaces hand the composer through the input store, taken once by the composer on
  // screen (React's usePendingComposerText, the attachment intake and useComposerExternalSubmits):
  // into the shown session's or draft's editor, so a send in flight keeps its own snapshot.
  const pendingText = select(useInputStore, (state) => state.pendingInputText);
  const pendingTarget = select(useInputStore, (state) => state.pendingInputTarget);
  const sessionRestores = select(useInputStore, (state) => state.pendingSessionRestores);
  const composerRestore = select(useInputStore, (state) => state.pendingComposerRestore);
  const pendingFiles = select(useInputStore, (state) => state.attachedFiles);
  const pendingPreset = select(useInputStore, (state) => state.pendingPresetSubmit);
  const pendingDraftSubmit = select(useInputStore, (state) => state.pendingDraftSubmit);

  effect(() => {
    const editor = api();
    pendingText();
    pendingTarget();
    sessionRestores();
    const restore = composerRestore();
    key();
    const sessionId = props.sessionId;
    if (!editor) return;
    untracked(() => {
      const store = useInputStore.getState();
      if (restore && sessionId && !props.draft) {
        const identity = createChatDraftIdentity(getRuntimeKey(), props.directory, sessionId);
        const restoreTarget = restore.target.sessionId === sessionId && restore.target.runtimeKey === getRuntimeKey()
          ? restore.target : identity;
        const draft = store.consumePendingComposerRestore(restoreTarget);
        if (draft) {
          const attachments = draft.files.map((file) => ({
            id: allocateComposerAttachmentId(),
            filename: attachmentBasename(file.filename),
            mimeType: file.mimeType,
            size: 0,
            source: "pick" as const,
            restoredFile: file,
          }));
          const text = withMissingCitations(draft.text, attachments);
          drafts.edit(key(), text, attachments);
          editor.setDraft({ text, attachments });
          editor.focus();
        }
      }
      const restored = sessionId ? store.consumePendingSessionRestore(sessionId) : null;
      if (restored !== null) setEditorText(editor, restored);
      const pending = store.consumePendingInputText(null);
      if (pending?.text) {
        const current = editor.text();
        if (pending.mode === "append") {
          if (pending.text.trim()) setEditorText(editor, appendWithLineBreaks(current, pending.text));
        } else if (pending.mode === "append-inline") setEditorText(editor, appendInlineText(current, pending.text));
        else if (pending.mode === "slash-command") setEditorText(editor, withLeadingSlashCommand(current, pending.text));
        else setEditorText(editor, pending.text);
      }
      if (restored !== null || pending?.text) setTimeout(focusEditor, 0);
    });
  });

  effect(() => {
    const editor = api();
    const files = pendingFiles();
    if (!editor || files.length === 0 || parallelRun.holdsFiles()) return;
    untracked(() => {
      useInputStore.getState().setAttachedFiles([]);
      editor.attach(files.map((file) => ({ name: file.filename, mimeType: file.mimeType, size: file.size, file: file.file })));
    });
  });

  effect(() => {
    const editor = api();
    if (!editor || pendingPreset() === null) return;
    untracked(() => {
      const preset = useInputStore.getState().consumePendingPresetSubmit();
      if (preset) submitPreset(preset.text, preset.type);
    });
  });

  effect(() => {
    const editor = api();
    const pending = pendingDraftSubmit();
    const draftId = props.draft ? newDraft().draftId : null;
    if (!editor || pending === null) return;
    if (draftId === pending.draftId && (!choices.modelReady() || draftDefaultsPending())) return;
    untracked(() => {
      const text = useInputStore.getState().consumePendingDraftSubmit(draftId);
      if (!text) return;
      if (editor.controls.hasContent()) {
        setEditorText(editor, appendWithLineBreaks(editor.text(), text));
        return;
      }
      setEditorText(editor, text);
      if (!blocked()) editor.send();
    });
  });

  const inlineTarget = (): InlineCommentDraftTarget | null => {
    const btw = btwActive() ? btwComposerId() : null;
    const sessionKey = btw ?? props.sessionId ?? (props.draft ? "draft" : "");
    const directory = btw ? btwDirectory() : targetDirectory();
    return sessionKey && directory ? { directory, sessionKey } : null;
  };
  const referenceTarget = () => {
    if (btwActive()) return null;
    const workDraftId = props.draft ? newDraft().workDraftId : null;
    const composerKey = workDraftId ? workDraftComposerKey(workDraftId) : props.sessionId;
    const directory = targetDirectory() || (props.draft && newDraft().target === "chat" ? chatsRoot() : "");
    return composerKey || props.draft ? createChatDraftIdentity(getRuntimeKey(), directory, composerKey) : null;
  };
  const linkedPages = useHook(() => useDraftLinkedReferences(referenceTarget()).filter((reference) => reference.kind === "shared-page"));
  const allInlineDrafts = select(useInlineCommentDraftStore, (state) => state.drafts);
  const inlineDrafts = (): InlineCommentDraft[] => {
    allInlineDrafts();
    const target = inlineTarget();
    return target ? useInlineCommentDraftStore.getState().getDrafts(target) : [];
  };
  effect(() => {
    const inline = inlineTarget();
    const attachments = referenceTarget();
    untracked(() => useInputStore.getState().setComposerAddress({ inline, attachments }));
  });
  cleanup(() => useInputStore.getState().setComposerAddress(null));

  const hasContext = computed(() => inlineDrafts().length > 0 || linkedPages().length > 0);

  // focusChatInput() (comments, the terminal's Attach selection) finds the main composer's editor
  // through the DOM in React; NSH has none, so the composer registers its editor as the forwarder
  // while it is mounted.
  effect(() => {
    const editor = api();
    if (!editor) return;
    setComposerFocusForwarder(focusEditor);
  });
  cleanup(() => setComposerFocusForwarder(null));

  // React's input redirect types a printable key the shell captures into the composer on screen; the
  // composer that is mounted registers it, and declines by itself when it is not visible or focused.
  effect(() => {
    const editor = api();
    if (!editor) return;
    setComposerKeyRedirect((event) => editor.redirectKey(event));
    return () => setComposerKeyRedirect(null);
  });

  // React's useComposerSessionLifecycle puts the caret in the composer when a new-session draft opens
  // (mod+n, the sidebar's +, a picker), and the draft composer here is a host of its own that mounts
  // with the draft, so it takes that focus once its editor is ready. Without it the new draft left
  // document.activeElement on the body and typing went nowhere.
  let draftFocusTaken = false;
  effect(() => {
    const editor = api();
    if (draftFocusTaken || !props.draft || !editor || !newDraft().open) return;
    draftFocusTaken = true;
    untracked(() => queueMicrotask(() => editor.focus()));
  });

  // Stop, as React's: the action button turns into Stop while the shown session has a turn running,
  // and Escape twice in the composer within 3 s stops it (useComposerAbortEscape, armed through the
  // session UI store, under React's non-customizable abort_run shortcut, which the shortcut bridge
  // binds). React logs a failed abort; here it says so in a toast rather than doing nothing visible.
  // Stop leaves the prompt in history. The explicit Revert action can move it
  // back into the composer; Stop does not perform React's automatic take-back.
  const canStop = () => btwActive() ? btwBusy() : Boolean(props.sessionId) && busy();
  const stopping = new Set<string>();
  const stop = (sessionId: string) => {
    if (stopping.has(sessionId)) return;
    stopping.add(sessionId);
    void Data.abort(sessionId)
      .catch((error: unknown) => {
        const reason = error instanceof Error ? error.message : typeof error === "string" ? error : "";
        toast.error(t("spaces.group.actionFailed.stop", { reason }));
      })
      .finally(() => stopping.delete(sessionId));
  };
  const editorFocused = signal(false);
  const largePasteOffer = signal<{ id: number; kind: "text"; resolve: (action: "inline" | "attach", chosen: boolean, text?: string) => void } | null>(null);
  const composing = signal(false);
  const repositoryProvider = useHook(() => useRepositoryReferenceProvider(props.directory || null));
  const abortEscape = useHook(() => useComposerAbortEscape({
    isBlocked: () => untracked(btwActive),
    resolveTarget: () => ({ sessionId: props.sessionId, working: busy() }),
    abort: stop,
  }));
  const unregisterAbort = shortcutRegistry.register("abort_run", () => {
    const escape = untracked(abortEscape);
    if (!escape) return false;
    let handled = false;
    escape.handleKeyDown({
      key: "Escape",
      fromComposer: untracked(editorFocused),
      composing: untracked(composing),
      preventDefault: () => {
        handled = true;
      },
    });
    return handled;
  });
  cleanup(unregisterAbort);

  // React's cycle_agent (Tab by default) is bound on the chat input and declines everywhere else
  // (ModelControls' getCycleAgentDirectionFromEvent; useKeyboardShortcuts routes the key there). The
  // NSH editor is a native field that keeps Tab, so the shortcut bridge never sees it, and
  // global-shortcuts leaves the action unregistered for that reason: the binding belongs to the
  // composer, held while it has the focus and while no popup takes the list keys (the guard
  // prompt-history.ts uses for its own composer key).
  effect(() => {
    if (!editorFocused() || !api() || composer?.historySearchQuery() === null) return;
    const keystroke = modelControlsProps.cycleAgentKeystroke;
    if (!keystroke) return;
    const bindings = keystroke.includes("shift")
      ? { [keystroke]: () => cycleAgent(1) }
      : { [keystroke]: () => cycleAgent(1), [`shift+${keystroke}`]: () => cycleAgent(-1) };
    return keymap.bind(bindings, { when: "always" });
  });

  const agentStatusValues = () => {
    const id = props.sessionId;
    const recorded = id ? row()?.agent?.trim() ?? "" : "";
    const picked = agentPick();
    const saved = agentSaved();
    const prompt = (picked || saved || agentPromptName() || "").trim();
    return { id, recorded, picked, saved, prompt };
  };

  // React's composer rows carry the agent notice (useComposerRows' agentStatusText, under ChatInput's
  // showAgentStatus): a strip above the composer saying where the next message goes, shown while the
  // agent picked for the next message differs from the one the session recorded, and hidden while the
  // session's own agent is still being reconciled with the record.
  const agentStatusText = (): string | undefined => {
    if (btwActive() || parallelRun.strip().parallel.isActive) return undefined;
    const { id, recorded, picked, saved, prompt } = agentStatusValues();
    if (!id || !recorded || !prompt || prompt === recorded) return undefined;
    const reconciling = !picked && (
      !agentContextHydrated()
      || agentFollowed() !== recorded
      || Boolean(saved && saved !== prompt && (!agentCatalogLoaded() || agentCatalog().some((agent) => agent.name === saved))));
    if (reconciling) return undefined;
    const catalog = selectConfigAgentsForDirectory(useConfigStore.getState(), undefined);
    const agent = agentLabel(catalog.find((entry) => entry.name === prompt) ?? { name: prompt, displayName: "" }, template);
    return agentRoutedByAuto()
      ? t("chat.chatInput.agentStatus.selected", { agent })
      : t("chat.chatInput.agentStatus.nextMessage", { agent });
  };

  const classes = IS_MOBILE ? composerFooterClasses.mobile : composerFooterClasses.desktop;
  const controls = () => api()?.controls;

  const editor = (
    <Composer
      bare
      mobile={IS_MOBILE}
      expanded={IS_MOBILE ? undefined : expandedComposer()}
      onExpandedChange={IS_MOBILE ? undefined : (next) => useUIStore.getState().setExpandedInput(next)}
      placeholder={!btwActive() && composerMode() === "shell" ? t("chat.chatInput.placeholder.shell") : btwActive() ? t("chat.btw.mainComposerPlaceholder") : props.placeholder ?? t(IS_MOBILE ? "chat.chatInput.placeholder.chatCompact" : "chat.chatInput.placeholder.chat")}
      agents={agentEntries()}
      sessions={sessionEntries()}
      commands={btwOn() ? BTW_COMMANDS() : NO_COMMANDS}
      autocomplete={completions.composerProps}
      onPickCommand={(name) => {
        const id = props.sessionId;
        if (name !== "btw" || !id || !btwOn()) return false;
        return openBtw(id, "", drafts.draft(key()).attachments, true);
      }}
      sendDisabled={blocked()}
      // React runs `/btw` before it asks whether the session can take a message, so a busy session
      // still opens its side question.
      sendsWhileDisabled={(text) => (btwOn() && parseSlashCommand(text)?.name === "btw")
        || (!props.draft && Boolean(props.sessionId) && parseSlashCommand(text)?.name === "timeline")
        || (!guestSendHeld() && Boolean(guestRouteFor(text)))}
      interceptSend={() => !starting() && parallelRun.submit()}
      hasExternalContent={hasContext()}
      onLargePasteOfferChange={(offer) => largePasteOffer.set(offer)}
      inputMode={btwActive() ? "normal" : composerMode()}
      onInputModeChange={(mode) => {
        if (btwActive()) return false;
        composerMode.set(mode);
        return true;
      }}
      onFocusChange={(focused) => { editorFocused.set(focused); promptHistory.setFocused(focused); mobileShell?.onFocusChange(focused); }}
      history={promptHistory.source}
      onCompositionChange={(text) => composing.set(text !== null)}
      onReady={(ready) => {
        composer = ready;
        api.set(ready);
        ready.resetDraft();
        show(key());
      }}
      onDraftChange={(text, entries) => {
        const id = key();
        const hadError = drafts.error(id) !== null;
        drafts.edit(id, text, drafts.draft(id).attachments, entries);
        prepareTypedChat(text);
        if (hadError && key() === id) composer?.setNotice(null);
      }}
      onAttachmentsChange={(attachments) => {
        const id = key();
        drafts.edit(id, composer?.text() ?? drafts.draft(id).text, attachments);
      }}
      onSend={(message) => {
        const id = props.sessionId;
        const command = !props.draft && id ? parseSlashCommand(message.text) : null;
        if (command?.name === "timeline") {
          drafts.edit(key(), "", []);
          useUIStore.getState().setTimelineDialogOpen(true);
          return true;
        }
        if (id && btwOn() && command?.name === "btw") {
          if (btwActive() && (btwPanel().creating || btwPanels()[id]?.pendingSend)) return false;
          return openBtw(id, command.argument, message.attachments, false);
        }
        const guestRoute = guestRouteFor(message.text);
        if (guestRoute) return submitGuest(message, guestRoute);
        if (blocked()) return false;
        if (props.draft) return start(message);
        if (id && btwActive()) return sendBtw(id, message);
        if (!id || !prompt(id, message)) return false;
        props.scrollToBottomOnSend?.();
        return true;
      }}
    />
  );

  // Read through getters, so the panel's stage follows only the panel's state: a session list
  // write (each relist) must not make the live fork transcript again.
  const btwPanelProps = {
    testID: "btw-panel",
    get panel() {
      return btwPanel();
    },
    get collapsedBusy() {
      return btwBusy();
    },
    onSetCollapsed: (parentId: string, collapsed: boolean) => useBtwStore.getState().setPanelState(parentId, { collapsed }),
    onPromote: promoteFork,
    onDestroy: destroyFork,
    onClearanceChange: (clearance: FloatingPanelClearance | null) => publishClearance("btw", clearance),
    // Made untracked: the panel's stage calls it, and the body's own reads (the side store it
    // opens) must not make the stage, and with it the fork's transcript, again.
    renderLiveBody: (ref: { btwSessionId: string; directory: string }) => untracked(() => (
      <LiveBtwBody
        testID="btw-panel-live"
        sessionId={ref.btwSessionId}
        directory={ref.directory}
        boundaryMessageID={btwPanel().boundaryMessageID}
        working={btwBusy()}
      />
    )),
  };

  const pickFiles = () => void controls()?.pickFiles();
  const send = () => controls()?.send();

  const goalEnabled = select(useUIStore, (state) => state.sessionGoalEnabled);
  const goalSession = () => props.draft ? null : props.sessionId;
  const goal = observeSessionGoal(goalSession, () => props.directory || null, goalEnabled, busy);
  const objectiveContent = observeGoalObjective(goalSession, () => goalEnabled() ? goal() : null);
  const goalCheckAvailable = observeGoalCheckAvailable(() => targetDirectory() || null, goalEnabled);
  const goalArmed = select(useSessionGoalArmStore, (state) => state.armed);
  const goalProps = {
    get goal() {
      return goal();
    },
    get objectiveContent() {
      return objectiveContent();
    },
    setSessionGoal,
    clearSessionGoal,
    get goalCheckAvailable() {
      return goalCheckAvailable();
    },
    get armed() {
      return goalArmed();
    },
    onArmedChange: (armed: boolean) => useSessionGoalArmStore.getState().setArmed(armed),
  };

  const { dock: formDock, childPermissions, refreshPermissions } = liveForms(() => props.draft ? null : props.sessionId, () => props.directory, async (id, directory) => {
    const picks = choices.picks(id);
    const slash = picks.model?.indexOf("/") ?? -1;
    const model = picks.model && slash > 0 ? { providerID: picks.model.slice(0, slash), id: picks.model.slice(slash + 1), variant: picks.variant ?? undefined } : undefined;
    if (model || picks.agent) await opencodeClient.applySendSelection(id, { model, agent: picks.agent ?? undefined }, directory, getRuntimeKey());
    return () => choices.sent(id, picks.revision);
  });

  const permissions = computed(() => props.draft ? [] : [
    ...pendingPermissions().items.filter(ask => ask.session === props.sessionId).map(permissionRequestOf),
    ...childPermissions(),
  ]);
  const permissionActions = livePermissionActions();
  const form = renderComposerForm({
    testID: "composer-form",
    get sessionId() {
      return props.sessionId;
    },
    get directory() {
      return targetDirectory() || null;
    },
    get newSessionDraftOpen() {
      return props.draft;
    },
    get inputMode() {
      return btwActive() ? "normal" : composerMode();
    },
    isMobile: IS_MOBILE,
    get expansion(): "desktop" | null {
      return expandedComposer() ? "desktop" : null;
    },
    get keyboardOpen() {
      return IS_MOBILE && keyboardFrame().height > 0;
    },
    isVSCode: false,
    mobileShell,
    mobileModelControls: IS_MOBILE ? modelControlsProps : undefined,
    get mobileHolders() {
      return { controlsPanelOpen: mobilePanel() !== null };
    },
    onExpandMobile: () => mobileShell?.expand(),
    radius: Number.parseFloat(classes.radius),
    get hasContent() {
      return controls()?.hasContent() ?? false;
    },
    get canSend() {
      return controls()?.canSend() ?? false;
    },
    get canAbort() {
      return canStop();
    },
    get sessionBusy() {
      return busy();
    },
    get isDragging() {
      return controls()?.dragging() ?? false;
    },
    onPrimaryAction: send,
    onAbort: () => {
      const forkId = btwActive() ? btwPanel().btwSessionId : null;
      if (forkId && canStop()) stop(forkId);
      else if (props.sessionId && canStop()) stop(props.sessionId);
    },
    get isBtwActive() {
      return btwActive();
    },
    get isBtwPanelVisible() {
      return btwVisible();
    },
    get hasPendingPermission() {
      return permissions().length > 0;
    },
    formDock,
    permissionDock: {
      get permissions() { return permissions(); },
      isFromSubagent: id => id !== props.sessionId,
      get offline() { return connectionStatus().state !== "open"; },
      shortcutHints: (permission) => {
        const shortcuts = permissionActions(permission.sessionID, permission.id)?.shortcuts;
        return shortcuts ? {
          permission_allow_once: shortcuts.once,
          permission_allow_always: shortcuts.always,
          permission_deny: shortcuts.reject,
        } : undefined;
      },
      respond: async (permission, reply) => {
        try {
          if (!permissions().some(item => item.id === permission.id && item.sessionID === permission.sessionID)) return;
          if (permission.sessionID !== props.sessionId) {
            try { await opencodeClient.replyToPermission(permission.sessionID, permission.id, reply, { directory: props.directory }); }
            finally { refreshPermissions(); }
            return;
          }
          const action = permissionActions(permission.sessionID, permission.id);
          if (!action || action.disabled) return;
          await action.respond(reply);
        } catch (error) {
          console.error("[PermissionDock] Failed to respond to permission:", error);
        }
      },
      testID: "composer-live-permission",
    },
    onExitBtw: exitBtw,
    get btwPanel() {
      return btwOn() ? btwPanelProps : undefined;
    },
    onPickLocalFiles: pickFiles,
    onRunInParallel: parallelRun.open,
    get parallel() {
      return parallelRun.strip();
    },
    editorSlot: editor,
    get contextRows() {
      return hasContext() ? (
        <>
        <Each of={linkedPages()} key={composerReferenceKey}>
          {(page) => (
            <View class="flex-row items-center gap-2 px-3 py-1">
              <Text class="min-w-0 flex-1 truncate text-sm text-foreground">{page().title || t("chat.sharedPage.untitled")}</Text>
              <IconButton icon="close" label={t("chat.chatInput.contextPreview.remove")} onPress={() => removeReceivedPageReference(referenceTarget(), composerReferenceKey(page()))} />
            </View>
          )}
        </Each>
        <ComposerContextRows
          testID="composer-context-rows"
          draftTarget={inlineTarget()}
          drafts={inlineDrafts()}
          isMobile={IS_MOBILE}
          surfaceActive
          onOpenAttachment={noop}
          updateDraft={(owner, draftId, updates) => useInlineCommentDraftStore.getState().updateDraft(owner, draftId, updates)}
          removeDraft={(owner, draftId) => useInlineCommentDraftStore.getState().removeDraft(owner, draftId)}
        />
        </>
      ) : undefined;
    },
    get historySearchOpen() { return promptHistory.open(); },
    historySearch: promptHistory.panel,
    get largeTextPasteOffer() { return largePasteOffer() ?? undefined; },
    get composerTopRows() {
      if (props.draft) return starting() ? <ComposerStatusStrip icon="loader-4" spin text={t("chat.draft.creatingSession")} /> : undefined;
      const goalRow = !btwActive() && goalEnabled() && goal() ? (
        <SessionGoalRow
          sessionId={goalSession()}
          directory={props.directory || undefined}
          goal={goal()}
          objectiveContent={objectiveContent()}
          sessionStatus={busy() ? { type: "busy" } : { type: "idle" }}
          setSessionGoalStatus={setSessionGoalStatus}
        />
      ) : undefined;
      const status = agentStatusText();
      if (!goalRow && !status) return undefined;
      return (
        <>
          {goalRow}
          {status ? <ComposerStatusStrip testID="composer-agent-status" text={status} /> : null}
        </>
      );
    },
    get footer() {
      return {
        ...classes,
        messageLength: controls()?.length() ?? 0,
        ...permission.footer(),
        // Escape twice in the composer stops a run (abort_run above); the Stop tooltip names it.
        escapeStops: !IS_MOBILE,
        dictationActive: false,
        ...dictation.footer(),
        repositoryProvider: repositoryProvider() ?? undefined,
        onOpenGitHubPicker: () => controls()?.setNotice(t("common.unavailable")),
        onOpenAttachSheet: pickFiles,
        onStartDictation: noop,
        onDictationInsert: (text: string) => controls()?.insertText(text),
        onDictationInsertAndSend: (text: string) => controls()?.insertText(text),
        onDictationSendStart: noop,
        onDictationStart: noop,
        onDictationContentHeightChange: noop,
        btwSelection: btwSelection(),
        modelSessionId: btwComposerId(),
        waitingForOpenCode: false,
        modelControlsProps,
        parallelRun: parallelRun.footer(),
        // React refuses the send with "Select a provider and model before sending."; the disabled
        // Send says so in its tooltip.
        sendLabel: choices.sendBlockedReason() ? t("chat.chatInput.toast.noModelSelected") : undefined,
        goalProps,
      };
    },
    get mobileModelAgentRow() {
      return IS_MOBILE ? mobileModelAgentRow() : undefined;
    },
    get pill() {
      return {
        message: api()?.text() ?? "",
        footerIconButtonClass: classes.footerIconButtonClass,
        iconSizeClass: classes.iconSizeClass,
        sendIconSizeClass: classes.sendIconSizeClass,
        stopIconSizeClass: classes.stopIconSizeClass,
        onOpenGitHubPicker: () => controls()?.setNotice(t("common.unavailable")),
        onOpenAttachSheet: pickFiles,
        onStartDictation: noop,
        ...dictation.pill(),
      };
    },
    get draftTargets() {
      return props.draft ? draftTargets() : undefined;
    },
    get draftPresentation() {
      return desktopDraft()
        ? { heading: heading(), projectLabel: target().projectLabel }
        : undefined;
    },
    get autocomplete() {
      return completions.popups();
    },
    get presetChips() {
      return desktopDraft()
        ? { onSubmit: startStarter, deviceIsMobile: false }
        : undefined;
    },
  });

  return (
    <View testID={props.testID ?? "composer-host"} class={desktopDraft() ? "w-full flex-1 justify-center" : expandedComposer() ? "flex w-full min-h-0 flex-1 flex-col" : "w-full"}>
      {form}
      {() => IS_MOBILE && props.draft ? <MobileDraftTargetSheets {...draftTargets()} openPicker={mobileDraftPicker()} onOpenPickerChange={mobileDraftPicker.set} /> : null}
    </View>
  );
}
