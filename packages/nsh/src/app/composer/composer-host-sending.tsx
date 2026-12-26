import { cleanup, computed, effect, keymap, signal, untracked, View } from "nsh";

import { useDraftLinkedReferences } from "@/components/chat/composer/linkedReferenceDrafts";
import { appendInlineText, appendWithLineBreaks, withLeadingSlashCommand } from "@/components/chat/composer/text";
import { getCycledPrimaryAgentName, type MobileControlsPanel } from "@/components/chat/mobileControlsUtils";
import type { ResolvedStarter } from "@/components/chat/useDraftStarters";
import { useRepositoryReferenceProvider } from "@/components/references/referenceSources";
import { agentLabel } from "@/lib/agentLabel";
import { cycleThinkingVariant } from "@/lib/cycleThinkingVariant";
import { useTabletLayout } from "@/lib/device";
import { stopPendingResends } from "@/lib/opencode/prompt-resend";
import { isAutoModel } from "@/lib/routing/autoModel";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { selectConfigAgentsForDirectory, useConfigStore } from "@/stores/useConfigStore";
import { useInlineCommentDraftStore, type InlineCommentDraft } from "@/stores/useInlineCommentDraftStore";
import { useUIStore } from "@/stores/useUIStore";
import { useInputStore } from "@/sync/input-store";

import { stagedReverts } from "../../chat/staged-reverts";
import { t, template } from "../../lib/i18n";
import { createMobileComposerShell } from "../../mobile/composer-shell";
import { useComposerAbortEscape } from "../../ported/hooks/useComposerAbortEscape";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { composerFooterClasses } from "../../ui/composer-footer.states";
import type { PasteChoice } from "../../ui/composer/editor-files";
import { MobileAgentButton } from "../../ui/mobile-agent-button";
import { MobileEffortButton } from "../../ui/mobile-effort-button";
import { MobileModelButton } from "../../ui/mobile-model-button";
import { ModelControls } from "../../ui/model-controls";
import { toast } from "../../ui/toast";
import { createAttachmentPreview } from "./attachment-preview";
import { markOutsideComposerPick, storePicks } from "./composer-choices";
import { createComposerDictationHost } from "./composer-dictation-host";
import { bindComposerAddress, bindComposerFocus } from "./composer-focus";
import type { ComposerHostDraft } from "./composer-host-draft";
import { drafts, failure, hasMessage } from "./composer-host-model";
import type { ComposerHostTargets } from "./composer-host-targets";
import type { ComposerHostProps } from "./ComposerHost";
import { createModelPickerHost } from "./model-picker-host";
import { createParallelRun } from "./parallel-run";
import { addPendingFiles, showPendingRestore } from "./pending-draft";
import { createPhoneHeight } from "./phone-height";
import { returnPrompt } from "./returned-prompts";
import { lacksModel } from "./send-failure";
import { stopSession } from "./stop-take-back";

export function createComposerSending(draftState: ComposerHostDraft, targetState: ComposerHostTargets, props: ComposerHostProps) {
  const {
    choices, IS_MOBILE, btwActive, btwComposerId, newDraft, api, key, blocked, composerSession, draftDirectory, focusEditor,
    draftDefaultsPending, referenceTarget, inlineTarget, btwBusy, btwDirectory, busy, row, agentPick, agentSaved, agentPromptName,
    agentContextHydrated, agentFollowed, agentCatalogLoaded, agentCatalog, agentRoutedByAuto, draftIdentity, checks,
  } = draftState;
  const { btwSelection, setEditorText, working, queue, shortcut } = targetState;

  const modelControlsProps = createModelPickerHost(
    { sessionId: () => props.sessionId, focusInput: () => draftState.composer?.focus() },
    choices.controls(() => props.sessionId),
  );
  const attachmentPreview = createAttachmentPreview({ attachments: () => draftState.composer?.attachments() ?? [], directory: () => props.directory, mobile: IS_MOBILE });
  const mobilePanel = signal<MobileControlsPanel>(null);
  const phoneHeight = IS_MOBILE ? createPhoneHeight(() => draftState.composer?.editorHeight() ?? 0) : undefined;
  const tablet = useHook(() => useTabletLayout());
  const mobileShell = IS_MOBILE ? createMobileComposerShell({
    alwaysExpanded: () => tablet().enabled && !tablet().roomyForOnePanel,
    draftKey: () => props.sessionId ?? `draft:${props.directory}`,
    overlayOpen: () => false,
    holdOpen: () => false,
    focusEditor: () => draftState.composer?.focus(),
    exitFullscreen: () => draftState.composer?.collapseFullscreen(),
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
          <MobileAgentButton currentSessionId={props.sessionId} directory={props.sessionId ? props.directory : null} onOpenAgentPanel={() => mobilePanel.set("agent")} onCycleAgent={cycleAgent} restingAgentColor={modelControlsProps.restingAgentColor} className="shrink-0 px-0" />
        </>
      )}
    </View>
  );
  const parallelRun = createParallelRun({
    enabled: !IS_MOBILE,
    draftOpen: () => props.draft && newDraft().open && newDraft().target !== "chat",
    projectId: () => newDraft().selectedProjectId ?? null, draftId: () => newDraft().draftId,
    editor: api,
    setText: setEditorText,
    clear: (editor) => {
      editor.resetDraft();
      drafts.edit(key(), "", []);
    },
    reportFailure: (error) => toast.error(failure(error)),
  });

  const submitPreset = (text: string, type: "command" | "skill") => {
    const editor = draftState.composer;
    if (!editor || (!blocked() && (checks.refuses(() => submitPreset(text, type)) || lacksModel(storePicks().model)))) return;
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
      const composerId = props.draft ? composerSession() : sessionId;
      if (restore && composerId) {
        showPendingRestore({ restore, composerId, directory: props.draft ? draftDirectory() : props.directory, key: key(), drafts, editor });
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
      addPendingFiles({ files, key: key(), drafts, editor });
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
    if (draftId === pending.draftId && (!choices.catalogLoaded() || !choices.modelPicked() || draftDefaultsPending())) return;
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
  const linkedPages = useHook(() => useDraftLinkedReferences(referenceTarget()).filter((reference) => reference.kind === "shared-page"));
  const allInlineDrafts = select(useInlineCommentDraftStore, (state) => state.drafts);
  const inlineDrafts = (): InlineCommentDraft[] => {
    allInlineDrafts();
    const target = inlineTarget();
    return target ? useInlineCommentDraftStore.getState().getDrafts(target) : [];
  };
  bindComposerAddress(inlineTarget, referenceTarget);

  const hasContext = computed(() => inlineDrafts().length > 0 || linkedPages().length > 0);

  bindComposerFocus({
    api,
    mobile: IS_MOBILE,
    chatOpen: () => !props.draft && Boolean(props.sessionId),
    draftOpen: () => props.draft === true && newDraft().open,
    focusEditor: () => focusEditor(),
  });

  // Stop, as React's: the action button turns into Stop while the shown session has a turn running,
  // and Escape twice in the composer within 3 s stops it (useComposerAbortEscape, armed through the
  // session UI store, under React's non-customizable abort_run shortcut, which the shortcut bridge
  // binds). React logs a failed abort; here it says so in a toast rather than doing nothing visible.
  // Stopping a prompt nothing answered yet takes it back into an empty composer (stop-take-back.ts).
  const canStop = () => btwActive() ? btwBusy() : Boolean(props.sessionId) && working();
  const stopping = new Set<string>();
  const stop = (sessionId: string) => {
    if (stopping.has(sessionId)) return;
    stopping.add(sessionId);
    stopPendingResends(sessionId);
    const main = sessionId === props.sessionId;
    void stopSession({
      sessionId, directory: main ? props.directory : btwDirectory(),
      isIdle: () => props.sessionId !== sessionId || !busy(),
      restore: returnPrompt,
      canTakeBack: () => main && props.sessionId === sessionId && !row()?.parentId && !stagedReverts().has(sessionId) && queue.messages().length === 0
        && !hasMessage(drafts.draft(key())) && !hasContext(),
    })
      .catch((error: unknown) => {
        const reason = error instanceof Error ? error.message : typeof error === "string" ? error : "";
        toast.error(t("spaces.group.actionFailed.stop", { reason }));
      })
      .finally(() => stopping.delete(sessionId));
  };
  const editorFocused = signal(false);
  const largePasteOffer = signal<PasteChoice | null>(null);
  const composing = signal(false);
  const repositoryProvider = useHook(() => useRepositoryReferenceProvider(props.directory || null));
  const abortEscape = useHook(() => useComposerAbortEscape({
    isBlocked: () => untracked(btwActive),
    resolveTarget: () => ({ sessionId: props.sessionId, working: working() }),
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
    if (!editorFocused() || !api() || draftState.composer?.historySearchQuery() === null) return;
    const keystroke = modelControlsProps.cycleAgentKeystroke;
    if (!keystroke) return;
    const bindings = keystroke.includes("shift")
      ? { [keystroke]: () => cycleAgent(1) }
      : { [keystroke]: () => cycleAgent(1), [`shift+${keystroke}`]: () => cycleAgent(-1) };
    return keymap.bind(bindings, { when: "always" });
  });

  const applySuggestion = (text: string) => {
    if (!draftState.composer) return;
    setEditorText(draftState.composer, text);
    if (mobileShell) mobileShell.expand();
    else requestAnimationFrame(focusEditor);
  };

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
  const dictation = createComposerDictationHost({
    mobile: IS_MOBILE, classes, mobileShell, drafts, blocked, promptReadOnly: () => props.promptReadOnly?.() === true, aside: btwActive, editor: () => draftState.composer, setText: setEditorText, shortcut: () => shortcut("toggle_dictation"),
    place: () => ({ newSessionDraftId: props.draft ? newDraft().draftId : null, identity: draftIdentity() }),
  });
  const controls = () => api()?.controls;

  return {
    dictation, hasContext, phoneHeight, parallelRun, inlineDrafts, attachmentPreview, largePasteOffer, editorFocused, mobileShell,
    composing, controls, modelControlsProps, mobilePanel, classes, canStop, stop, linkedPages, agentStatusText, applySuggestion,
    repositoryProvider, mobileModelAgentRow, startStarter,
  };
}

export type ComposerHostSending = ReturnType<typeof createComposerSending>;
