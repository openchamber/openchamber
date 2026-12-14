import { cleanup, host, signal, Text, View } from "nsh";

import { AUTO_MODEL_ID, AUTO_PROVIDER_ID } from "@/lib/routing/autoModel";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { bridgeThemes } from "../../src/state/theme-bridge";
import type { ComposerEditorHandle } from "../../src/ui/composer-editor";
import { renderComposerForm } from "../../src/ui/render-composer-form";
import {
  baseBranch, commentDraft, composerButtonClass, composerDirectory, composerFormState, composerIconClass, composerProject, composerSession,
  composerThemeRadius, initialBtw, initialText,
} from "../../src/ui/render-composer-form.states";
import { probe } from "../probe";

const noop = () => undefined;

export function RenderComposerFormFixture() {
  const state = composerFormState(String(host.params.state ?? ""));
  const ready = signal(!state.rtl);
  const mobile = state.mobile ?? false;
  const expanded = signal(state.expanded ?? false);
  const comment = signal(state.comment ?? false);
  const history = signal(state.history ?? false);
  const paste = signal(state.paste);
  const btw = signal(state.btw ?? false);
  const text = signal(initialText(state));
  let editor: ComposerEditorHandle | undefined;
  cleanup(host.on("composer-form:focus-editor", () => editor?.focus()));
  const withModelPicker = host.params.modelPicker === "true";
  if (withModelPicker) {
    useConfigStore.setState({ currentProviderId: AUTO_PROVIDER_ID, currentModelId: AUTO_MODEL_ID });
    useUIStore.setState({ isMobile: false, isModelSelectorOpen: false });
  }
  const sessionId = state.noSession || state.draft ? null : composerSession;
  const theme = bridgeThemes().currentTheme;
  const project = state.draft === "chat" ? { ...composerProject, kind: "chat" as const } : composerProject;
  const context = {
    inputMode: state.shell ? "shell" as const : "normal" as const,
    knownAgentNames: new Set<string>(), confirmedMentions: new Set<string>(), knownSlashNames: new Set<string>(),
    knownSnippetTriggers: new Set<string>(), attachmentFilenames: [],
  };
  const attach = () => { probe("attach-comment")(); comment.set(false); };
  const genericControls = {
    footerIconButtonClass: composerButtonClass, iconSizeClass: composerIconClass, sendIconSizeClass: "size-4", stopIconSizeClass: "size-3",
    onOpenGitHubPicker: probe("pick-reference"), onOpenAttachSheet: probe("attach-sheet"), onStartDictation: probe("dictation"),
  };
  if (state.rtl) void showLocale("ar").then(() => ready.set(true));
  return (
    <View testID="fixture" class="self-start justify-end bg-background text-foreground" style={{ width: state.width ?? (host.params.wide === "true" ? 1000 : 700), height: 570, direction: state.rtl ? "rtl" : "ltr" }}>
      {() => ready() ? renderComposerForm({
        testID: "composer-form", sessionId, directory: composerDirectory,
        isMobile: mobile, isVSCode: state.vscode ?? false, newSessionDraftOpen: Boolean(state.draft), inputMode: context.inputMode,
        radius: composerThemeRadius,
        get expansion() { return expanded() && state.expanded ? mobile ? "mobile" : "desktop" : null; },
        get mobileComposerExpanded() { return expanded(); },
        mobileReturnKeySends: mobile, useCompactChatPlaceholder: state.vscode,
        get hasContent() { return Boolean(text()); },
        get canSend() { return Boolean(text()) && !state.firstSend; },
        pendingFirstSend: state.firstSend, canAbort: state.busy ?? false,
        sessionBusy: state.busy, isPageWaiting: state.waiting, unavailableDraftMachine: state.draft === "unavailable",
        onPrimaryAction: () => probe(`send:${text()}`)(), onAbort: probe("abort"), onExpandMobile: () => { probe("expand")(); expanded.set(true); },
        onPickLocalFiles: probe("attach-files"), onRunInParallel: probe("parallel"), onExitBtw: () => { probe("exit-btw")(); btw.set(false); },
        get isBtwActive() { return btw(); },
        get isBtwPanelVisible() { return btw(); },
        messageSelectionActive: state.selection, recordingActive: state.recording,
        isDragging: Boolean(state.dropping), isInternalDrag: state.dropping === "mention",
        editor: {
          get value() { return text(); },
          languageContext: context,
          onChange: ({ value }) => text.set(value),
          ref: (handle) => { editor = handle; },
        },
        get pill() { return { ...genericControls, message: text() }; },
        get footer() {
          return {
            ...genericControls, messageLength: text().length, footerPaddingClass: "px-2 py-1.5", footerGapClass: "gap-1",
            permissionMode: "ask", permissionModesLock: null, isPermissionAutoAcceptInteractive: true, dictationActive: false,
            onCyclePermissionMode: probe("permission"), onDictationInsert: noop, onDictationInsertAndSend: noop,
            onDictationSendStart: noop, onDictationStart: noop, onDictationContentHeightChange: noop, btwSelection: initialBtw,
            waitingForOpenCode: state.waiting ?? false,
            modelControlsProps: withModelPicker ? { testID: "composer-model", autoReady: true } : undefined,
          };
        },
        draftTargets: state.draft ? {
          showSelectors: !state.exitDraft, exiting: state.exitDraft ?? false, presentationClassName: "", onOpenPicker: (picker: string) => probe(`picker:${picker}`)(),
          projects: [project], selectedProject: project, selectedDirectory: composerDirectory, selectedBranchLabel: baseBranch.label,
          selectedBranchIsKnown: true, hasUncommittedChanges: false, projectRootBranchOption: baseBranch,
          worktreeBranchOptions: [], spaceBranchOptions: [], machineBranchOptions: [], branchItems: [baseBranch], showBranchSelector: true,
          onProjectChange: noop, onDirectoryChange: noop, theme,
        } : undefined,
        draftPresentation: state.draft && !mobile ? { heading: state.draft === "chat" ? "Start a new chat" : "Start work in {project}", projectLabel: project.label } : undefined,
        presetChips: state.draft && state.draft !== "chat" ? { onSubmit: probe("preset") } : undefined,
        composerTopRows: state.busy ? <Text>Preparing the draft</Text> : null,
        contextRows: state.vscode ? <Text>Attached context</Text> : null,
        selectionBar: state.selection ? { selectedCount: 2, onEnd: probe("end-selection") } : undefined,
        get mobileComment() {
          return comment() ? {
            draft: commentDraft, theme, attach,
            handlers: { onTextChange: noop, onCancel: () => comment.set(false), onAttach: attach, onDictationInsert: noop,
              onDictationInsertAndSend: noop, onEditorFocus: noop, onEditorBlur: noop, onDictationActiveChange: noop },
          } : undefined;
        },
        get historySearchOpen() { return history(); },
        get historySearch() {
          return history() ? { history: [{ text: "Find the release notes", attachments: [] }], initialQuery: "release", olderRequest: 0,
            onPick: () => { probe("pick-history")(); history.set(false); text.set("Find the release notes"); }, onClose: () => history.set(false) } : undefined;
        },
        get largeTextPasteOffer() {
          const kind = paste();
          return kind ? { id: 1, kind, resolve: (action, chosen, next) => {
            probe(`paste:${action}:${String(chosen)}`)();
            if (next) text.set(next);
            paste.set(undefined);
          } } : undefined;
        },
      }) : null}
    </View>
  );
}
