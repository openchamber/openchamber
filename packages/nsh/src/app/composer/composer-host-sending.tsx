import { cleanup, computed, effect, keymap, signal, untracked, View } from "nsh";

import { useDraftLinkedReferences } from "@/components/chat/composer/linkedReferenceDrafts";
import { getCycledPrimaryAgentName, type MobileControlsPanel } from "@/components/chat/mobileControlsUtils";
import type { ResolvedStarter } from "@/components/chat/useDraftStarters";
import { agentLabel } from "@/lib/agentLabel";
import { cycleThinkingVariant } from "@/lib/cycleThinkingVariant";
import { useTabletLayout } from "@/lib/device";
import { stopPendingResends } from "@/lib/opencode/prompt-resend";
import { isAutoModel } from "@/lib/routing/autoModel";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { useConfigStore } from "@/stores/useConfigStore";
import { useInlineCommentDraftStore, type InlineCommentDraft } from "@/stores/useInlineCommentDraftStore";
import { useUIStore } from "@/stores/useUIStore";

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
import { markOutsideComposerPick } from "./composer-choices";
import { createComposerDictationHost } from "./composer-dictation-host";
import { bindComposerAddress, bindComposerFocus } from "./composer-focus";
import type { ComposerHostDraft } from "./composer-host-draft";
import { failure, hasMessage } from "./composer-host-model";
import type { ComposerHostTargets } from "./composer-host-targets";
import type { ComposerHostProps } from "./ComposerHost";
import { takeHandedInput } from "./handed-input";
import { createModelPickerHost } from "./model-picker-host";
import { createParallelRun } from "./parallel-run";
import { pickPinnedAgent } from "./pinned-choices";
import { createPhoneHeight } from "./phone-height";
import { returnPrompt } from "./returned-prompts";
import { lacksModel } from "./send-failure";
import { stopSession } from "./stop-take-back";

export function createComposerSending(draftState: ComposerHostDraft, targetState: ComposerHostTargets, props: ComposerHostProps) {
  const {
    drafts, PINNED, MAILBOX, pinnedSelection, pinnedCatalog, choices, IS_MOBILE, btwActive, btwComposerId, newDraft, api, key, blocked, composerSession, draftDirectory, focusEditor,
    draftDefaultsPending, referenceTarget, inlineTarget, btwWorking, btwDirectory, busy, row, agentPick, agentSaved, agentPromptName,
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
  if (pinnedCatalog) Object.defineProperties(modelControlsProps, {
    catalogDirectory: { get: () => pinnedCatalog().folder },
    modelsReadiness: { get: () => pinnedCatalog().models },
    agentsReadiness: { get: () => pinnedCatalog().agentsReadiness },
    agents: { get: () => pinnedCatalog().agents },
    favoriteModels: { get: () => pinnedCatalog().lists.favoriteModelsList },
    recentModels: { get: () => pinnedCatalog().lists.recentModelsList },
    hiddenModels: { get: () => pinnedCatalog().hiddenModels },
  });
  const cycleAgent = (direction: 1 | -1 = 1) => {
    if (pinnedSelection) {
      const { agent, model } = untracked(pinnedSelection);
      const id = props.sessionId;
      if (!id || (model && isAutoModel(model.providerId, model.modelId))) return;
      const following = getCycledPrimaryAgentName(modelControlsProps.agents ?? [], agent, direction, useUIStore.getState().favoriteAgents);
      if (following) pickPinnedAgent(id, following, pinnedSelection);
      return;
    }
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
    enabled: !IS_MOBILE && !PINNED,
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
    if (!editor || (!blocked() && (checks.refuses(() => submitPreset(text, type)) || lacksModel(choices.shown().model)))) return;
    const typed = editor.text().trim();
    const preset = typed ? `${text}${type === "command" ? " " : "\n"}${typed}` : text;
    setEditorText(editor, preset);
    if (!blocked()) editor.send();
  };
  const startStarter = (starter: ResolvedStarter) => submitPreset(starter.submitText, starter.ref.type);

  takeHandedInput({
    pinned: MAILBOX, api, key, drafts, focusEditor, setEditorText, submitPreset, blocked,
    sessionId: () => props.sessionId,
    composerId: () => props.draft ? composerSession() : props.sessionId,
    directory: () => props.draft ? draftDirectory() : props.directory,
    draftId: () => props.draft ? newDraft().draftId : null,
    draftReady: () => choices.catalogLoaded() && choices.modelPicked() && !draftDefaultsPending(),
    holdsFiles: () => parallelRun.holdsFiles(),
  });
  const linkedPages = useHook(() => useDraftLinkedReferences(referenceTarget()).filter((reference) => reference.kind === "shared-page"));
  const allInlineDrafts = select(useInlineCommentDraftStore, (state) => state.drafts);
  const inlineDrafts = (): InlineCommentDraft[] => {
    allInlineDrafts();
    const target = inlineTarget();
    return target ? useInlineCommentDraftStore.getState().getDrafts(target) : [];
  };
  if (!PINNED) bindComposerAddress(inlineTarget, referenceTarget);

  const hasContext = computed(() => inlineDrafts().length > 0 || linkedPages().length > 0);

  bindComposerFocus({
    api,
    mobile: IS_MOBILE,
    pinned: MAILBOX,
    chatOpen: () => !props.draft && Boolean(props.sessionId),
    draftOpen: () => props.draft === true && newDraft().open,
    focusEditor: () => focusEditor(),
    setText: setEditorText,
  });

  // Stop, as React's: the action button turns into Stop while the shown session has a turn running,
  // and Escape twice in the composer within 3 s stops it (useComposerAbortEscape, armed through the
  // session UI store, under React's non-customizable abort_run shortcut, which the shortcut bridge
  // binds). React logs a failed abort; here it says so in a toast rather than doing nothing visible.
  // Stopping a prompt nothing answered yet takes it back into an empty composer (stop-take-back.ts).
  const canStop = () => btwActive() ? btwWorking() : Boolean(props.sessionId) && working();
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
    const catalog = agentCatalog();
    const agent = agentLabel(catalog.find((entry) => entry.name === prompt) ?? { name: prompt, displayName: "" }, template);
    return agentRoutedByAuto()
      ? t("chat.chatInput.agentStatus.selected", { agent })
      : t("chat.chatInput.agentStatus.nextMessage", { agent });
  };

  const classes = IS_MOBILE ? composerFooterClasses.mobile : composerFooterClasses.desktop;
  const dictation = createComposerDictationHost({
    mobile: IS_MOBILE, classes, mobileShell, drafts, blocked, promptReadOnly: () => props.promptReadOnly?.() === true, aside: btwActive, pinned: PINNED, editor: () => draftState.composer, setText: setEditorText, shortcut: () => shortcut("toggle_dictation"),
    place: () => ({ newSessionDraftId: props.draft ? newDraft().draftId : null, identity: draftIdentity() }),
  });
  const usedHere = (focused: boolean) => dictation.setFocused(focused && !btwActive());
  const controls = () => api()?.controls;

  return {
    usedHere, dictation, hasContext, phoneHeight, parallelRun, inlineDrafts, attachmentPreview, largePasteOffer, editorFocused, mobileShell,
    composing, controls, modelControlsProps, mobilePanel, classes, canStop, stop, linkedPages, agentStatusText, applySuggestion,
    mobileModelAgentRow, startStarter,
  };
}

export type ComposerHostSending = ReturnType<typeof createComposerSending>;
