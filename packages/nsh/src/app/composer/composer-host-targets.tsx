import { effect, signal, untracked } from "nsh";

import { normalizePath } from "@/components/chat/composer/attachments/filePaths";
import { useDraftHeading } from "@/components/chat/useDraftHeading";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useHeldQueuedSendRestore } from "@/hooks/useHeldQueuedSendRestore";
import { BTW_BOUNDARY_INSTRUCTION } from "@/lib/btw";
import { getChatDraftIdentityKey } from "@/lib/chatDraftPersistence";
import { formatShortcutForDisplay } from "@/lib/shortcuts/bindings";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { toSendModel } from "@/lib/spaces/space-send";
import { useBtwStore } from "@/stores/useBtwStore";
import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { useUIStore } from "@/stores/useUIStore";
import { useIsPageWaiting } from "@/sync/global-blocking-requests";
import { useInputStore } from "@/sync/input-store";
import { useSelectionStore } from "@/sync/selection-store";

import { useProjectsInSidebarOrder } from "../../ported/components/session/sidebar/list/useProjectsInSidebarOrder";
import { sessions as listed } from "../../sources/desktop-data";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { getRuntimeKey } from "../../state/runtime-switch";
import type { ComposerApi, ComposerMessage } from "../../ui/composer/Composer";
import { toast } from "../../ui/toast";
import { btwActions } from "../btw/btw-actions";
import { btwPendingComposerKey, forgetStartedFork, noteStartedFork } from "../btw/btw-state";
import { chatActionUnavailable } from "../connection/action-availability";
import { getProjectDisplayLabel, selectDraftDirectory, selectDraftProject } from "../draft/draft-target";
import { createDraftQuickWorktree } from "../draft/quick-worktree";
import { picksOfBtw } from "./btw-selection";
import { storePicks } from "./composer-choices";
import { contextItems, moveComposerContext, takeComposerContext } from "./composer-context";
import type { ComposerHostDraft } from "./composer-host-draft";
import { btwFailure, drafts, hasMessage, NO_OPTIONS, sessionKey, type DraftPicker, type RootBranch } from "./composer-host-model";
import type { ComposerHostProps } from "./ComposerHost";
import { createFollowUpSend } from "./follow-up-send";
import { createMessageQueue } from "./message-queue";
import { createPermissionControl } from "./permission-control";
import { readPrompt } from "./prompt-commands";
import { promptFiles } from "./prompt-files";
import { lacksModel, reportSendFailure } from "./send-failure";
import { reviewLoopRunning } from "./session-wait-strips";

export function createComposerTargets(draftState: ComposerHostDraft, props: ComposerHostProps, { hasContext }: { hasContext: () => boolean }) {
  const {
    draftIdentity, inlineTarget, referenceTarget, choices, btwActive, requests, busy, key, composerMode, promptHistory, sessionFolder,
    blocked, checks, btwSelection, btwPanel, show, btwDirectory, current, target, targetDirectory, theme, refreshDraftTarget, exiting,
    prepareTypedChat, api, btwOn,
  } = draftState;

  const targets = { draftIdentity: () => untracked(draftIdentity), inlineTarget: () => untracked(inlineTarget), referenceTarget: () => untracked(referenceTarget) };
  const queue = createMessageQueue({
    ...targets, drafts, choices, sessionKey, directory: () => props.directory,
    sessionId: () => (props.draft || btwActive() ? null : props.sessionId),
  });
  const pageWaiting = useHook(() => useIsPageWaiting(props.sessionId ?? null));
  const held = requests.held;
  const working = () => busy() && !held();
  const reviewing = reviewLoopRunning(props);
  const followUp = createFollowUpSend({
    ...targets, drafts, choices, sessionKey, queue, working, reviewing, pageWaiting, asking: requests.asking, directory: () => props.directory,
    lacksModel: () => lacksModel(storePicks().model),
    key, isShell: () => composerMode() === "shell", isShown: (from) => draftState.mounted && key() === from,
    waiting: requests.waitingOnSend,
    recordHistory: promptHistory.record,
    sendFailureReporter: sessionFolder.sendFailureReporter,
    leaveShell: (from) => { if (untracked(key) === from) composerMode.set("normal"); },
    onSent: (result) => props.onSent?.(result),
  });
  const restWaits = () => !props.draft && !btwActive() && queue.sendable().length > 0;
  const sendRest = () => {
    const id = props.sessionId;
    if (!id || !untracked(restWaits) || untracked(blocked) || hasMessage(drafts.draft(key())) || untracked(hasContext)) return false;
    if (checks.refuses(() => draftState.composer?.send())) return true;
    followUp.sendRest(id);
    return true;
  };
  const sendQueued = (messageId: string) => {
    if (!props.sessionId || untracked(chatActionUnavailable) || untracked(reviewing)) return;
    const config = queue.messages().find((item) => item.id === messageId)?.sendConfig;
    if (checks.refuses(() => sendQueued(messageId), toSendModel({ providerId: config?.providerID, modelId: config?.modelID }) ?? undefined)) return;
    followUp.sendQueued(props.sessionId, messageId);
  };
  useHook(() => useHeldQueuedSendRestore(((identity) => identity && getChatDraftIdentityKey(identity))(draftIdentity()), null));

  const btwPicks = () => picksOfBtw(untracked(btwSelection));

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
    draftState.btwImmediate = argument ? { key: targetKey, text: argument } : null;
    const hasFork = btwPanel().btwSessionId !== null;
    queueMicrotask(() => {
      if (clearEditor) draftState.composer?.resetDraft();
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
    draftState.btwImmediate = null;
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
    if (lacksModel(picks.model ?? null)) return false;
    const context = takeComposerContext(untracked(inlineTarget));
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
      void promptFiles(message.attachments, directory, () => getRuntimeKey() === runtimeKey)
        .then(async (files) => ({ files, prompt: await readPrompt(message.text, directory, null) }))
        .then(async ({ files, prompt }) => btwActions.start({
          parentSessionId: parentId,
          runtimeKey,
          question: prompt.text,
          directory,
          files,
          picks,
          context: [...await contextItems(context), ...prompt.instructions],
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
          noteStartedFork({ parentSessionId: parentId, id: session.id, directory: forkDirectory, boundaryMessageID });
          drafts.move(sendKey, sessionKey(session.id));
          moveComposerContext({ directory, sessionKey: pendingId }, { directory: forkDirectory, sessionKey: session.id }, runtimeKey);
          useBtwStore.getState().setPanelState(parentId, { pending: false, creating: false, pendingSend: undefined });
          useSelectionStore.getState().clearSessionSelections(pendingId);
        })
        .catch((error: Error) => {
          if (!owns()) {
            drafts.settled(sendKey, token);
            return;
          }
          useBtwStore.getState().setPanelState(parentId, { pending: true, creating: false, collapsed: false, pendingSend: undefined });
          const restored = drafts.failed(sendKey, message, null, token);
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
    void promptFiles(message.attachments, directory, () => getRuntimeKey() === runtimeKey)
      .then((files) => {
        // React's send appends the message to the fork's input history before it sends, once it
        // checked the send's runtime: after a server switch neither the history nor the send happens.
        if (getRuntimeKey() !== runtimeKey) throw new Error("runtime changed");
        promptHistory.record(runtimeKey, forkId, directory, message.text, message.attachments);
        return files;
      })
      .then(async (files) => ({ files, prompt: await readPrompt(message.text, directory, forkId) }))
      .then(async ({ files, prompt }) => btwActions.sendInto({
        runtimeKey,
        sessionId: forkId,
        directory,
        notes: [{ text: BTW_BOUNDARY_INSTRUCTION }, ...await contextItems(context), ...prompt.instructions],
        onContextAdmitted: context.delivered,
        text: prompt.text,
        files,
        picks,
      }))
      .catch((error: Error) => {
        const restored = drafts.failed(sendKey, message, null, token);
        if (!restored) return;
        reportSendFailure(error, message.attachments.length > 0);
        context.restore(null, !hasMessage(restored));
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
      onRefreshTarget: refreshDraftTarget,
      onCreateQuickWorktree: () => void createDraftQuickWorktree(),
      shortcuts: {
        projectPicker: shortcut("open_draft_project_picker"),
        worktreePicker: shortcut("open_draft_worktree_picker"),
        addProject: shortcut("add_project"),
        newLead: shortcut("new_lead"),
      },
      showSelectors: !exiting(),
      exiting: exiting(),
      presentationClassName: `transition-opacity duration-[120ms] ease-out motion-reduce:transition-none ${exiting() ? "pointer-events-none opacity-0" : ""}`,
      onOpenPicker: (picker: DraftPicker) => mobileDraftPicker.set(picker),
      getComposerInput: () => draftState.composer,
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

  return {
    openBtw, btwSelection, setEditorText, working, queue, shortcut, exitBtw, sendRest, sendBtw, followUp, promoteFork, destroyFork,
    mobileDraftPicker, restWaits, reviewing, pageWaiting, sendQueued, permission, draftTargets, heading,
  };
}

export type ComposerHostTargets = ReturnType<typeof createComposerTargets>;
