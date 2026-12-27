import { cleanup, colorScheme, computed, effect, signal, untracked } from "nsh";
import { useContext, useMemo } from "react";

import { normalizePath } from "@/components/chat/composer/attachments/filePaths";
import { guestComposerReference, withComposerReferences } from "@/components/chat/composer/composerReferences";
import { NEW_CHAT_DRAFT_DIRECTORY, resolveWorkDraftComposerKey } from "@/components/chat/composer/input/composerDraftIdentity";
import { readLinkedReferences, useLinkedReferenceDrafts } from "@/components/chat/composer/linkedReferenceDrafts";
import { referencesLinkedIn, referenceTextLink } from "@/components/chat/composer/referenceLinks";
import { reservedComposerCommandNames, routeGuestSlashCommand } from "@/components/chat/composer/submit/guestCommands";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { useComposerConfigDirectory } from "@/hooks/useComposerConfigDirectory";
import { useGuestCommands } from "@/hooks/useGuestSurfaces";
import { useSessionActivity } from "@/hooks/useSessionActivity";
import { withMissingCitations } from "@/lib/attachmentIdentity";
import { getChatsRoot, subscribeChatsRoot } from "@/lib/chatDirectories";
import { createChatDraftIdentity, workDraftComposerKey } from "@/lib/chatDraftPersistence";
import type { GuestCommandRoute } from "@/lib/guests/commands";
import { useGuestDialogStore } from "@/lib/guests/dialog-store";
import { runGuestCommand } from "@/lib/guests/run-command";
import { isMiniChatWindow } from "@/lib/miniChatWindow";
import { AUTO_PROVIDER_ID } from "@/lib/routing/autoModel";
import { toSendModel } from "@/lib/spaces/space-send";
import { getDefaultTheme } from "@/lib/theme/themes";
import { useContextStore } from "@/stores/contextStore";
import { useBtwStore } from "@/stores/useBtwStore";
import { selectCommandsForComposer, useCommandsStore } from "@/stores/useCommandsStore";
import { useConfigStore } from "@/stores/useConfigStore";
import type { InlineCommentDraftTarget } from "@/stores/useInlineCommentDraftStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSelectionStore } from "@/sync/selection-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { focusContextPanelOwner } from "../../host/context-panel-window";
import { phoneSurface } from "../../host/phone-surface";
import { t } from "../../lib/i18n";
import { sessions as listed } from "../../sources/desktop-data";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { captureRuntimeInstance, getRuntimeKey } from "../../state/runtime-switch";
import { draftsOfField, type DraftField } from "../../chat/live-drafts";
import type { ComposerApi, ComposerMessage } from "../../ui/composer/Composer";
import type { SessionEntry } from "../../ui/composer/suggestions";
import { toast } from "../../ui/toast";
import { btwHoldsDock, btwPendingComposerKey, createBtwPanelState, holdActiveBtwComposer } from "../btw/btw-state";
import { chatActionUnavailable } from "../connection/action-availability";
import { submittedSession } from "../draft/draft-exit";
import { createBtwSelection } from "./btw-selection";
import { createChatRequests } from "./chat-requests";
import { createComposerAutocomplete } from "./composer-autocomplete";
import { createComposerChoices, hydrateDraftDefaults } from "./composer-choices";
import { drafts as sharedDrafts, draftSendKey, failure, folderDraftKey, noop, sessionKey } from "./composer-host-model";
import type { ComposerHostProps } from "./ComposerHost";
import { createDraftLanguage } from "./draft-language";
import { createDraftTargetState } from "./draft-target-state";
import { createFirstSend } from "./first-send";
import { isFirstSendPending, isSessionBeingCreated, keepCaretIn, keptCaretOwner } from "./first-sends";
import { createComposerSession } from "./composer-session";
import { createLatestReplyChoice } from "./latest-reply-choice";
import { createMissingAttachments } from "./missing-attachments";
import { createPanelClearance } from "./panel-clearance";
import { createPinnedCatalog, createPinnedSelection, pinnedChoices } from "./pinned-choices";
import { createComposerPromptHistory } from "./prompt-history";
import { useReturnedPrompts } from "./returned-prompts";
import { createSendChecks } from "./send-checks";
import { createSessionCommandSend } from "./session-command-send";
import { createSessionFolder } from "./session-folder";
import { followShownDraft } from "./shown-draft";
import { createStartText } from "./start-text";
import { recoverInterruptedSends } from "./unconfirmed-sends";

const startText = createStartText(sharedDrafts);

export function createComposerDraft(props: ComposerHostProps, { openBtw, followDictation }: { openBtw: (parentId: string, argument: string, attachments: ComposerMessage["attachments"], clearEditor: boolean) => boolean; followDictation: Parameters<typeof createFirstSend>[0]["followMoved"] }) {
  const IS_MOBILE = untracked(phoneSurface);
  const PINNED = untracked(() => props.pinned === true);
  const MAILBOX = PINNED ? untracked(() => props.sessionId) : null;
  // React's useComposerExpansion: the store's expanded input, never beside an active /btw
  // composer. Off phones it fills the column (ChatColumn); the expand_input shortcut owns the key.
  const expandedInput = select(useUIStore, (state) => state.isExpandedInput);
  const expandedComposer = () => !IS_MOBILE && !PINNED && !btwActive() && expandedInput();
  let composer: ComposerApi | undefined;
  const field: DraftField = {
    key: () => mounted ? key() : "",
    shown: () => composer ? { text: composer.text(), attachments: composer.attachments(), confirmedMentions: composer.mentions() } : null,
  };
  const drafts = draftsOfField(sharedDrafts, field);
  const api = signal<ComposerApi | null>(null);
  const focusEditor = focusContextPanelOwner(() => composer?.focus());

  const desktopDraft = () => props.draft && !IS_MOBILE;
  const draftCentered = () => desktopDraft() && !isMiniChatWindow();

  // React's composer input mode: a leading "!" makes the line a shell command
  // (createComposerKeyHandler) and its send goes through session.shell (routeMessage).
  const composerMode = signal<"normal" | "shell">("normal");

  // The draft's targets (draft-target-state.ts); the project root's branch and the target's changes come from git.
  const draftTargetState = createDraftTargetState(() => props.draft);
  const { newDraft, target } = draftTargetState;
  const submitted = select(useSessionUIStore, submittedSession);
  const exiting = () => props.draft && submitted() !== null;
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
  const publishClearance = createPanelClearance((clearance) => props.onFloatingPanelClearance?.(clearance));
  const requests = untracked(() => props.requests) ?? createChatRequests({
    sessionId: () => props.draft ? null : props.sessionId,
    directory: () => props.directory,
    pinned: PINNED,
    onClearanceChange: publishClearance,
  });

  const row = createComposerSession(() => props.sessionId);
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
  const btwActive = computed(() => Boolean(btwComposerId()) && !btwPanel().collapsed);
  const btwVisible = () => btwOn() && btwHoldsDock(btwPanel(), requests.asking());
  const btwRow = () => {
    const id = btwPanel().btwSessionId;
    return id ? listed().items.find((item) => item.id === id) : undefined;
  };
  const btwBusy = () => btwRow()?.busy === true;
  const btwTurnHeld = signal(false);
  const btwWorking = () => btwBusy() && !btwTurnHeld();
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
      return id && !isSessionBeingCreated(id) ? { sessionId: id, side: btwActive() ? "btw" : PINNED ? "panel" : undefined, directory: (btwActive() ? btwPanel().btwDirectory : null) ?? (targetDirectory() || null) } : null;
    },
    directory: () => targetDirectory() || null, inputMode: () => btwActive() ? "normal" : composerMode(),
    composer: () => api(), onClearanceChange: (value) => publishClearance("history", value) });

  const draftDirectory = () => newDraft().target === "chat" ? NEW_CHAT_DRAFT_DIRECTORY
    : newDraft().bootstrapPendingDirectory ?? newDraft().directoryOverride ?? targetDirectory();
  const composerSession = () => props.draft ? resolveWorkDraftComposerKey(newDraft()) : btwActive() ? btwComposerId() : props.sessionId ?? null;
  const draftIdentity = () => createChatDraftIdentity(getRuntimeKey(), props.draft ? draftDirectory() : targetDirectory(), composerSession());
  const key = () => props.draft
    ? folderDraftKey(draftDirectory(), resolveWorkDraftComposerKey(newDraft()))
    : btwActive() ? sessionKey(btwComposerId() ?? "")
    : props.sessionId ? sessionKey(props.sessionId) : "";
  const editKey = () => {
    const id = props.draft ? submitted() : null;
    return id ? sessionKey(id) : key();
  };
  const sessionFolder = createSessionFolder(() => (props.draft ? null : props.directory || null));
  const starting = () => props.draft && (exiting() || drafts.isSending(draftSendKey(newDraft().draftId)) || drafts.isSending(key()));
  const completedWorktree = computed(() => desktopDraft() && newDraft().bootstrapPendingDirectory ? targetDirectory() : null);
  const latestReply = createLatestReplyChoice(() => (props.draft || PINNED || btwActive() ? null : props.sessionId ?? null));
  const configChoices = createComposerChoices(
    targetDirectory,
    () => PINNED ? "" : (props.draft ? `draft:${targetDirectory()}` : props.sessionId ?? ""),
    () => (props.draft || PINNED ? null : row()),
    latestReply,
    completedWorktree,
  );
  const pinnedSelection = PINNED ? createPinnedSelection(() => props.sessionId, targetDirectory) : null;
  const pinnedCatalog = PINNED ? createPinnedCatalog(targetDirectory) : null;
  const choices = pinnedSelection ? pinnedChoices(configChoices, pinnedSelection) : configChoices;
  // The agent notice's inputs, read as signals so the row follows a pick (a Tab cycle) the way React's
  // component state does; getState() reads in the row getter would never re-render it.
  const agentPromptName = pinnedSelection ? () => pinnedSelection().agent ?? null : select(useConfigStore, (state) => state.currentAgentName ?? null);
  const agentPick = select(useSelectionStore, (state) => (props.sessionId ? state.getSessionAgentPick(props.sessionId) : null));
  const agentSaved = select(useSelectionStore, (state) => (props.sessionId ? state.getSessionAgentSelection(props.sessionId) : null));
  const agentFollowed = select(useSelectionStore, (state) => (props.sessionId ? state.sessionFollowedAgents.get(props.sessionId) ?? null : null));
  const agentCatalogLoaded = pinnedCatalog ? () => pinnedCatalog().agentsReadiness.isLoaded : select(useConfigStore, (state) => state.agentsLoaded);
  const agentCatalog = pinnedCatalog ? () => pinnedCatalog().listed : select(useConfigStore, (state) => state.agents ?? []);
  const agentRoutedByAuto = pinnedSelection ? () => pinnedSelection().model?.providerId === AUTO_PROVIDER_ID : select(useConfigStore, (state) => state.currentProviderId === AUTO_PROVIDER_ID);
  const agentContextHydrated = select(useContextStore, (state) => state.hasHydrated);

  const completions = createComposerAutocomplete({
    directory: targetDirectory,
    sessionId: () => props.sessionId,
    api,
    guestCommands,
    runCommand: (command) => {
      const id = props.sessionId;
      if (command.name !== "btw" || !id || !btwOn()) return false;
      return openBtw(id, "", drafts.draft(key()).attachments, true);
    },
  });
  const sessionEntries = (): SessionEntry[] =>
    listed().items.filter((item) => item.archived == null && item.id !== props.sessionId).map((item) => ({ id: item.id, title: item.title }));
  const agentEntries = choices.agents;
  const draftLanguage = createDraftLanguage({
    directory: targetDirectory,
    agentNames: () => agentEntries().map((agent) => agent.name),
    mentionsEnabled: () => composerMode() === "normal" && !btwActive(),
    api,
  });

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

  const blocked = () => {
    if (chatActionUnavailable()) return true;
    if (props.draft) {
      return (targetDirectory() === "" && newDraft().target !== "chat") || starting();
    }
    const id = props.sessionId;
    if (id && btwActive()) {
      const panel = btwPanel();
      return panel.creating || Boolean(btwPanels()[id]?.pendingSend) || drafts.isSending(key());
    }
    return !id || isFirstSendPending(id);
  };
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

  let caretKeptIn: string | null = null;
  const show = (id: string, selectText = false) => {
    if (key() !== id) return;
    if (selectText && keptCaretOwner() !== null && keptCaretOwner() === (props.draft ? newDraft().draftId : props.sessionId)) {
      caretKeptIn = id;
      keepCaretIn(null);
    }
    composer?.setDraft(drafts.draft(id), selectText && caretKeptIn !== id);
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
    if (chatDraftId() === null || !text.trim() || starting() || untracked(chatActionUnavailable)) return;
    // A failed background preparation does not block editing. Send can retry and report the error.
    void useSessionUIStore.getState().prepareChatDraftDirectory().catch(noop);
  };

  followShownDraft({
    drafts, key, show, startText: isMiniChatWindow() ? null : startText, newChat: () => props.draft, session: composerSession, btw: btwActive,
    draftId: () => props.draft ? defaultsDraftId() : null,
    directory: () => props.draft ? draftDirectory() : targetDirectory(),
    composer: () => composer ?? null,
    onOtherDraft: () => {
      composerMode.set("normal");
      composer?.dropWaitingSend();
    },
    onShown: () => prepareTypedChat(drafts.draft(key()).text),
  });
  const returned = computed(() => `${key()}\n${drafts.returned(key())}`);
  const missingAttachments = createMissingAttachments({ identity: draftIdentity, attached: () => drafts.draft(key()).attachments.map((file) => file.filename), returned });
  let seenReturns = "";
  effect(() => {
    const current = returned();
    const id = key();
    const again = seenReturns.startsWith(`${id}\n`) && current !== seenReturns;
    seenReturns = current;
    if (again && drafts.returnedTo(id, field)) untracked(() => show(id));
  });

  if (!PINNED) effect(() => {
    const runtimeKey = getRuntimeKey();
    untracked(() => recoverInterruptedSends(runtimeKey, { shown: () => untracked(draftIdentity), restore: drafts.recover }));
  });
  useReturnedPrompts({ shown: draftIdentity, recover: drafts.recover, focus: focusEditor });

  const guestRouteFor = (text: string) => btwActive()
    ? null : routeGuestSlashCommand(text, composerMode(), guestCommands());
  const guestSendHeld = () => props.draft
    ? starting() || (!targetDirectory() && newDraft().target !== "chat")
    : !props.sessionId || drafts.isSending(key());

  let mounted = true;
  cleanup(() => { mounted = false; });

  const sessionCommands = createSessionCommandSend({
    drafts, key, sessionId: () => props.sessionId, directory: () => props.directory,
    picks: (id) => choices.picks(id), working: () => busy(),
    beforeRun: () => {
      promptHistory.panel.onClose("blur");
      if (IS_MOBILE) composer?.blur();
    },
    showDraft: (draftKey) => show(draftKey),
    onRevertMoved: () => props.scrollToBottomOnSend?.(),
  });

  const submitGuest = (message: ComposerMessage, route: GuestCommandRoute) => {
    if (guestSendHeld()) return false;
    if (checks.refusesLogin()) return false;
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
        const reference = guestComposerReference(outcome.item);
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

  const btwSelection = createBtwSelection(btwComposerId);
  const shownProvider = select(useConfigStore, (state) => state.currentProviderId);
  const shownModel = select(useConfigStore, (state) => state.currentModelId);
  const checks = createSendChecks({
    key, aside: btwActive,
    target: () => props.draft
      ? { requestId: newDraft().pendingWorktreeRequestId ?? null, directory: newDraft().directoryOverride }
      : props.sessionId ? { requestId: null, directory: props.directory || null } : null,
    shownModel: () => btwActive() ? toSendModel(btwSelection().model) : pinnedSelection ? toSendModel(pinnedSelection().model) : toSendModel({ providerId: shownProvider(), modelId: shownModel() }),
  });

  const start = createFirstSend({
    drafts, choices, key, sessionKey, draftSendKey, composerMode, targetDirectory, completedWorktree, draftIdentity,
    draftDefaultsDirectory, defaultsHydration, defaultsCatalogReady, mounted: () => mounted,
    inlineTarget: () => inlineTarget(), referenceTarget: () => referenceTarget(),
    recordHistory: (...entry) => promptHistory.record(...entry), onSent: (result) => props.onSent?.(result),
    followMoved: (draftId, identity) => followDictation(draftId, identity),
  });

  return {
    drafts, PINNED, MAILBOX, pinnedSelection, pinnedCatalog, draftIdentity, inlineTarget, referenceTarget, choices, btwActive, requests, busy, key, composerMode, promptHistory, sessionFolder,
    blocked, checks, btwSelection, btwComposerId, btwPanel, show, btwDirectory, draftTargetState, target, targetDirectory, theme, exiting,
    prepareTypedChat, api, btwOn, IS_MOBILE, newDraft, composerSession, draftDirectory, focusEditor, draftDefaultsPending, btwBusy, btwTurnHeld, btwWorking,
    row, agentPick, agentSaved, agentPromptName, agentContextHydrated, agentFollowed, agentCatalogLoaded, agentCatalog,
    agentRoutedByAuto, expandedComposer, agentEntries, sessionEntries, completions, draftLanguage, guestSendHeld, guestRouteFor,
    starting, missingAttachments, editKey, sessionCommands, btwPanels, submitGuest, start, publishClearance, btwVisible, draftCentered,
    get mounted() { return mounted; },
    set mounted(value: typeof mounted) { mounted = value; },
    get btwImmediate() { return btwImmediate; },
    set btwImmediate(value: typeof btwImmediate) { btwImmediate = value; },
    get composer() { return composer; },
    set composer(value: typeof composer) { composer = value; },
  };
}

export type ComposerHostDraft = ReturnType<typeof createComposerDraft>;
