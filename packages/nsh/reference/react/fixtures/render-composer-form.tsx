import { useEffect, useRef, useState } from "react";
import { OpenCode } from "@opencode/client";

import { LargeTextPasteGesture } from "@/components/chat/composer/largeTextPaste";
import { useComposerAutocompleteState } from "@/components/chat/composer/input/useComposerAutocompleteState";
import { useComposerEditorState } from "@/components/chat/composer/input/useComposerEditorState";
import { renderComposerForm } from "@/components/chat/composer/input/renderComposerForm";
import { useParallelComposer } from "@/components/chat/composer/parallel/useParallelComposer";
import { createComposerText } from "@/components/chat/composer/state/composerText";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18n, useI18nStore } from "@/lib/i18n";
import { getDefaultTheme } from "@/lib/theme/themes";
import { useMessageSelectionStore } from "@/stores/useMessageSelectionStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import {
  baseBranch, commentDraft, composerButtonClass, composerDirectory, composerFormState, composerIconClass, composerProject, composerSession,
  composerThemeRadius, emptyBtwPanel, initialBtw, initialText,
} from "../../../src/ui/render-composer-form.states";
import type { ComposerFormState } from "../../../src/ui/render-composer-form.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noop = () => undefined;
const sdk = OpenCode.make({ baseUrl: "http://composer-fixture.test", fetch: async () => new Response(null, { status: 503 }) });

function tag(root: HTMLElement) {
  const suffixes = {
    '[data-theme-part="composer"]': "surface",
    '[data-chat-input-footer="true"]': "footer",
    '[data-mobile-composer-pill="true"]': "pill",
    '[data-mobile-composer-pill="true"] button[data-composer-morph-prompt]': "pill-prompt",
    "[data-message-selection-bar]": "selection",
    "[data-prompt-history-search]": "history",
    "[data-composer-choice]": "paste-choice",
  };
  root.querySelector('form[data-prompt-history-search-owner]')?.setAttribute("data-testid", "composer-form");
  for (const [selector, suffix] of Object.entries(suffixes)) {
    root.querySelector(selector)?.setAttribute("data-testid", `composer-form-${suffix}`);
  }
  for (const button of root.querySelectorAll("button")) {
    const label = button.getAttribute("aria-label");
    if (label === "Attach files" && button.closest(".absolute.inset-0")) button.setAttribute("data-testid", "composer-form-attach-drop");
    if (label === "Send message") button.setAttribute("data-testid", "composer-form-send");
  }
}

function Case({ state }: { state: ComposerFormState }) {
  const i18n = useI18n();
  const editorState = useComposerEditorState();
  const auto = useComposerAutocompleteState();
  const [text] = useState(() => createComposerText(initialText(state)));
  const [value, setValue] = useState(text.get);
  const [tick, setTick] = useState(0);
  const [expanded, setExpanded] = useState(state.expanded ?? false);
  const [paste, setPaste] = useState(state.paste);
  const [history, setHistory] = useState(state.history ?? false);
  const [comment, setComment] = useState(state.comment ?? false);
  const [btw, setBtw] = useState(state.btw ?? false);
  const [largeTextPasteGesture] = useState(() => new LargeTextPasteGesture());
  const dropZoneRef = useRef<HTMLDivElement>(null);
  const dictationHeightHostRef = useRef<HTMLDivElement>(null);
  const mobile = state.mobile ?? false;
  const currentSessionId = state.noSession || state.draft ? null : composerSession;
  const mode = state.shell ? "shell" : "normal";
  const shownProject = state.draft === "chat" ? { ...composerProject, kind: "chat" as const } : composerProject;
  const theme = getDefaultTheme(new URLSearchParams(location.search).get("scheme") === "dark");
  const setMessage = (next: string) => { text.set(next); setValue(next); setTick((prev) => prev + 1); };
  const parallel = useParallelComposer({ enabled: false, draftOpen: Boolean(state.draft), draftProjectId: shownProject.id, text, setMessage });
  const attachComment = () => setComment(false);
  const attachMobileCommentRef = useRef(attachComment);
  const mobileComment = {
    active: comment, draft: comment ? commentDraft : { status: "closed" as const }, submit: attachComment,
    handlers: { onTextChange: noop, onCancel: attachComment, onAttach: attachComment, onDictationInsert: noop,
      onDictationInsertAndSend: noop, onEditorFocus: noop, onEditorBlur: noop, onDictationActiveChange: noop },
  };
  const form = renderComposerForm({
    historySearchState: {
      setPromptHistorySearchForm: (node) => { editorState.composerFormRef.current = node; },
      promptHistorySearch: history ? { identity: "fixture-history", initialQuery: "release", olderRequest: 0 } : null,
    },
    largePasteState: { largeTextPasteGesture, largeTextPasteOffer: paste ? {
      id: 1, kind: paste, resolve: (_action, _chosen, next) => { if (next) setMessage(next); setPaste(undefined); },
    } : null },
    column: { chatColumnSession: null, columnPinned: false },
    autocompleteState: auto,
    dropState: { isDragging: Boolean(state.dropping), dropZoneRef, isInternalDrag: state.dropping === "mention" },
    i18n,
    editorState,
    draftText: { composerText: text, editorValueRevision: tick, editorHistoryRevision: 0 },
    mobilePanels: { mobileControlsPanel: null, setMobileControlsPanel: noop },
    sessionScope: {
      isBtwActive: btw, claimAttachmentSlot: noop, messageSelectionActive: state.selection ?? false, currentSessionId,
      currentSessionDirectoryForSync: composerDirectory, currentDirectory: composerDirectory, newSessionDraftOpen: Boolean(state.draft),
      inputMode: mode, btwComposerSessionId: null, isBtwPanelVisible: btw, hasPendingPermission: false, btwPanel: emptyBtwPanel,
    },
    sessionLifecycle: { handleExitBtw: () => setBtw(false), currentSessionPhase: state.busy ? "busy" : "idle", autoReviewRunning: false },
    draftHistory: { isPromptHistorySearchOpen: history, historyValues: [{ text: "Find the release notes", attachments: [] }] },
    mobileActions: {
      mobileCommentActive: comment, mobileComment, pickPromptHistoryCandidate: () => { setMessage("Find the release notes"); setHistory(false); },
      closePromptHistorySearch: () => setHistory(false), handleDictationSendStart: noop, handleDictationActiveChange: noop,
    },
    inlineContext: { attachMobileCommentRef },
    sendActions: { handlePrimaryAction: noop, handlePresetChipSubmit: noop, localCommand: false },
    expansion: { isDesktopExpanded: Boolean(state.expanded && !mobile), isMobileExpanded: Boolean(state.expanded && mobile), isComposerExpanded: state.expanded ?? false },
    preferences: {
      isMobile: mobile, inputBarOffset: 0, currentTheme: theme, chatInputRadius: `${composerThemeRadius}px`,
      hasHardwareKeyboard: false, mobileReturnKeySends: mobile, inputSpellcheckEnabled: false,
    },
    draftTarget: {
      showDesktopDraftPresentation: Boolean(state.draft && !mobile), draftPresentationClassName: "",
      draftHeading: state.draft === "chat" ? "Start a new chat" : "Start work in {project}", draftProjectLabel: shownProject.label,
      showDraftTargetSelectors: Boolean(state.draft && !state.exitDraft), selectedDraftProject: state.draft ? shownProject : null,
      draftProjects: state.draft ? [shownProject] : [], selectedMachineId: null, machineOptions: [], handleDraftMachineChange: noop,
      selectedDraftDirectory: composerDirectory, selectedDraftBranchLabel: baseBranch.label, selectedDraftBranchIsKnown: true,
      selectedDraftDirectoryHasUncommittedChanges: false, projectRootBranchOption: baseBranch, worktreeBranchOptions: [], spaceBranchOptions: [],
      machineBranchOptions: [], machineWorktreeOptions: [], handleCreateMachineWorktree: noop,
      draftBranchItems: [baseBranch], shouldShowDraftBranchSelector: true, handleDraftProjectChange: noop, handleDraftDirectoryChange: noop,
      refreshDraftTarget: noop, handleCreateSpace: noop, handleCreateCustomWorktree: noop, handleMobileDraftPickerChange: noop,
      unavailableDraftMachine: state.draft === "unavailable" ? { id: "unavailable", label: "Offline computer", unavailable: true } : null,
    },
    controls: {
      abortShortcutReaches: state.busy ?? false, pillText: value, footerIconButtonClass: composerButtonClass,
      iconSizeClass: composerIconClass, sendIconSizeClass: "size-4", stopIconSizeClass: "size-3", openMobileAttachSheet: noop,
      toggleDictation: noop, desktopDictating: false, iconButtonBaseClass: composerButtonClass,
      goalObjectiveLength: value.length, footerPaddingClass: "px-2 py-1.5", shownPermissionMode: "ask", permissionModesLock: null,
      isPermissionAutoAcceptInteractive: true, handlePermissionModeCycle: noop, setDesktopDictating: noop, waitingForOpenCode: state.waiting ?? false,
      footerGapClass: "gap-1",
    },
    props: { draftPresentationExiting: state.exitDraft, onOpenSettings: noop },
    mobileShell: { mobileComposerExpanded: expanded, mobileShell: {
      expanded, expand: () => setExpanded(true), focused: false, overlayHostBusy: false, dictationActive: false,
      holdDictationSend: noop, onDictationActiveChange: noop, onEditorFocus: noop, onEditorBlur: noop,
      skipNextOverlayCloseRestore: noop, cancelOverlayCloseRestore: noop,
    } },
    language: { attachmentFilenames: [], languageContext: {
      inputMode: mode, knownAgentNames: new Set(), confirmedMentions: new Set(), knownSlashNames: new Set(),
      knownSnippetTriggers: new Set(), attachmentFilenames: [],
    } },
    sendAvailability: {
      hasContent: Boolean(value), pendingFirstSend: state.firstSend ? { draftId: 1, sessionCreated: true } : null,
      canAbort: state.busy ?? false, canSend: Boolean(value) && !state.firstSend, isPageWaiting: state.waiting ?? false,
    },
    runtime: { isVSCode: state.vscode ?? false },
    referenceActions: { trackerPickers: [], guestAttachItems: [], openGuestAttach: noop },
    rows: {
      composerTopRows: state.busy ? <span>Preparing the draft</span> : null,
      contextRows: state.vscode ? <span>Attached context</span> : null, mobileModelAgentRow: null,
    },
    filePicker: { handlePickLocalFiles: noop },
    referencePicker: { openGitHubPicker: noop, repositoryProvider: null },
    editorActions: {
      handleAbort: noop, autocompleteOverlayPosition: null, dictationHeightHostRef, dictationContentHeight: null,
      dictationHeightLimit: null, useCompactChatPlaceholder: state.vscode ?? false, handleDictationContentHeightChange: noop,
    },
    completions: {
      handleCommandSelect: noop, handleSkillSelect: noop, handleSnippetSelect: noop, snippetDraftText: "",
      handleSnippetDraftSaved: noop, handleFileSelect: noop, handleAgentSelect: noop, handleSessionSelect: noop,
      handleExtensionMentionSelect: noop, handleEmojiSelect: noop,
    },
    fileDrop: { handleDropCapture: noop, handleDragEnter: noop, handleDragOver: noop, handleDragLeave: noop, handleDrop: noop, handleDragEnd: noop },
    parallelRun: { parallel, parallelProjectRef: null, handleRunInParallel: noop, parallelRun: null },
    editorHandlers: {
      handleEditorChange: (change) => { text.set(change.value); setValue(change.value); },
      handleEditorKeyDown: (event) => {
        if (event.key !== "Enter" || event.shiftKey || event.isComposing) return false;
        editorState.composerFormRef.current?.requestSubmit();
        return true;
      },
      handleEditorKeyUp: noop, handleEditorSelectionChange: noop, handleEditorBlur: noop,
    },
    paste: { handlePaste: noop },
    dictation: { handleDictationInsert: noop, handleDictationInsertAndSend: noop, markDictationStart: noop, recordingActive: state.recording ?? false },
    selection: { effectiveBtwSelection: initialBtw, btwModelSelectorOpen: false, setBtwModelSelectorOpen: noop, pinnedComposerSelection: null },
  });
  return (
    <div data-testid="fixture" dir={state.rtl ? "rtl" : "ltr"} className="flex flex-col justify-end bg-background text-foreground" style={{ width: state.width ?? 700, height: 570 }}>
      {form}
    </div>
  );
}

export function RenderComposerFormFixture() {
  const state = composerFormState(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1));
  const [ready, setReady] = useState(false);
  const [apis] = useState(createWebAPIs);
  useEffect(() => {
    if (state.selection) {
      useMessageSelectionStore.getState().begin(composerSession, "message:first");
      useMessageSelectionStore.getState().toggle(composerSession, "message:second");
    }
    void (state.rtl ? useI18nStore.getState().setLocale("ar") : Promise.resolve()).then(() => setReady(true));
    return () => useMessageSelectionStore.getState().end(composerSession);
  }, [state]);
  return (
    <LogoProviders>
      <RuntimeAPIContext.Provider value={apis}>
        <SyncProvider sdk={sdk} directory={composerDirectory}>
          <TooltipProvider>
            <PortalsInFixture />
            <Tagger apply={tag} />
            {ready ? <Case state={state} /> : null}
          </TooltipProvider>
        </SyncProvider>
      </RuntimeAPIContext.Provider>
    </LogoProviders>
  );
}
