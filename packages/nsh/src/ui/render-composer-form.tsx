import { cleanup, computed, effect, platform, safeAreaInsets, signal, Text, untracked, View, windowSize } from "nsh";
import type { JSX, ViewProps, ViewRef } from "nsh";
import { FileDropZone } from "openchamber-native";
import { MAX_MOBILE_COMPOSER_LINES, MAX_VISIBLE_COMPOSER_LINES } from "@/components/chat/composer/input/composerInputLimits";

import { liveProps } from "../app/live-props";
import { t } from "../lib/i18n";
import type { createMobileComposerShell, MobileComposerHolders } from "../mobile/composer-shell";
import type { Attachment } from "./composer/attachments";
import { trace } from "../testbuild/trace";
import { findAttachmentCitationRanges } from "@/components/chat/attachmentCitations";
import { withAttachmentChips } from "./attachment-citation-chips";
import { BtwPanel } from "./btw-panel";
import { composerColumnPadding } from "./composer-floating-panel";
import { comingChatWidth } from "./motion/chat-width";
import { Button } from "./button";
import { ComposerAutocompletePopups } from "./composer-autocomplete-popups";
import { ComposerDictation } from "./composer-dictation";
import { ComposerDraftTargets } from "./composer-draft-targets";
import { draftTitleLabel, renderDraftTitle } from "./composer-draft-title";
import { ComposerEditor } from "./composer-editor";
import { ComposerFooter } from "./composer-footer";
import { traceComposerFormRenders } from "./composer-form-trace";
import { DraftPresetChips } from "./draft-preset-chips";
import { Edge, TopLight } from "./edge";
import { RAISED_ELEVATION, RAISED_SHADOW } from "./elevation";
import { ActiveEditorFileSuggestion } from "./file-attachment";
import { FormDock } from "./form-dock";
import { Icon } from "./icon";
import { LargeTextPasteChoice } from "./large-text-paste-choice";
import { MessageSelectionBar } from "./message-selection-bar";
import { MobileCommentComposer } from "./mobile-comment-composer";
import { MobilePillComposer } from "./mobile-pill-composer";
import { ModelControls } from "./model-controls";
import { ParallelComposerStrip } from "./parallel-composer-strip";
import { PermissionDock } from "./permission-dock";
import { PromptHistorySearchPanel } from "./prompt-history-search-panel";
import { rem, scaled } from "./root-size";
import { inputColumnWidth } from "./chat-column-width";
import { typography } from "./typography";

type Footer = Parameters<typeof ComposerFooter>[0];
type Pill = Parameters<typeof MobilePillComposer>[0];
type Editor = Parameters<typeof ComposerEditor>[0];
type Autocomplete = Parameters<typeof ComposerAutocompletePopups>[0];
type DraftTargets = Parameters<typeof ComposerDraftTargets>[0];
type ComposerMode = "normal" | "shell";
type LargePaste = {
  id: number;
  kind: Parameters<typeof LargeTextPasteChoice>[0]["kind"];
  resolve: (action: "inline" | "attach", chosen: boolean, text?: string) => void;
};

export type ComposerFormProps = {
  sessionId: string | null;
  directory: string | null;
  selectionDirectory?: string | null;
  newSessionDraftOpen: boolean;
  inputMode: ComposerMode;
  isMobile: boolean;
  isVSCode: boolean;
  expansion?: "desktop" | "mobile" | null;
  mobileComposerExpanded?: boolean;
  radius: number;
  columnMaxWidth?: number;
  columnPadding?: number;
  inputBarOffset?: number;
  keyboardOpen?: boolean;
  hasHardwareKeyboard?: boolean;
  mobileReturnKeySends?: boolean;
  inputSpellcheckEnabled?: boolean;
  editorAutoCorrect?: Editor["autoCorrect"];
  useCompactChatPlaceholder?: boolean;
  hasContent: boolean;
  pendingFirstSend?: boolean;
  canSend: boolean;
  unavailableDraftMachine?: boolean;
  canAbort: boolean;
  isPageWaiting?: boolean;
  sessionBusy?: boolean;
  autoReviewRunning?: boolean;
  localCommand?: boolean;
  columnPinned?: boolean;
  onPrimaryAction: () => void;
  onAbort: () => void;
  onExpandMobile?: () => void;
  onPickLocalFiles: () => void;
  onRunInParallel?: () => void;
  onExitBtw?: () => void;
  claimAttachmentSlot?: () => void;
  invalidateLargePasteGesture?: () => void;
  hasOpenDropdown?: boolean;
  isEditorComposing?: boolean;
  isBtwActive?: boolean;
  isBtwPanelVisible?: boolean;
  hasPendingPermission?: boolean;
  messageSelectionActive?: boolean;
  recordingActive?: boolean;
  desktopDictating?: boolean;
  mobileDictationVisible?: boolean;
  dictationContentHeight?: number | null;
  dictationHeightLimit?: number | null;
  historySearchOpen?: boolean;
  /** The unit editor's props; ignored when `editorSlot` draws the editor. */
  editor?: Omit<Editor, "placeholder" | "editable" | "class" | "testID">;
  /**
   * The editor the owner draws in place of `ComposerEditor` (the app's live editor, which owns
   * attachments, drops, pastes and completions); the form keeps the surface, footer and draft rows.
   */
  editorSlot?: JSX.Element;
  onEditorShown?: (shown: boolean) => void;
  footer: Omit<Footer, "testID" | "isMobile" | "isVSCode" | "sessionId" | "directory" | "newSessionDraftOpen" | "radius" |
    "hasContent" | "canSend" | "canAbort" | "canQueueFollowUp" | "onPrimaryAction" | "onAbort" | "onPickLocalFiles" | "onRunInParallel" | "isBtw">;
  pill: Pick<Pill, "message" | "footerIconButtonClass" | "iconSizeClass" | "sendIconSizeClass" | "stopIconSizeClass" |
    "onOpenGitHubPicker" | "onOpenAttachSheet" | "onStartDictation"> &
    Partial<Pick<Pill, "repositoryProvider" | "trackerPickers" | "offline" | "followUpBehavior" | "dictationSupported" | "dictationShortcut">>;
  attachmentFilenames?: readonly string[];
  draftTargets?: Omit<DraftTargets, "testID" | "isVSCode" | "isMobile">;
  draftPresentation?: { heading: string; projectLabel?: string | null };
  presetChips?: Parameters<typeof DraftPresetChips>[0];
  mobileComment?: Parameters<typeof MobileCommentComposer>[0] & { attach: () => void };
  parallel?: Parameters<typeof ParallelComposerStrip>[0];
  autocomplete?: Omit<Autocomplete, "currentSessionId"> & { frame?: { ref: (view: ViewRef | null) => void; onLayout: () => void } };
  historySearch?: Parameters<typeof PromptHistorySearchPanel<Attachment>>[0];
  largeTextPasteOffer?: LargePaste;
  offline?: boolean;
  permissionDock?: Omit<Parameters<typeof PermissionDock>[0], "sessionId" | "directory" | "hidden" | "offline">;
  formDock?: Omit<Parameters<typeof FormDock>[0], "sessionId" | "directory" | "hidden">;
  btwPanel?: Omit<Parameters<typeof BtwPanel>[0], "parentSessionId" | "hidden" | "onExit">;
  selectionBar?: Omit<Parameters<typeof MessageSelectionBar>[0], "sessionId" | "directory" | "isMobile" | "radius">;
  mobileDictation?: Omit<Parameters<typeof ComposerDictation>[0], "isMobile" | "radius" | "renderTrigger" | "selectingMessages">;
  desktopDictation?: Omit<Parameters<typeof ComposerDictation>[0], "isMobile" | "radius" | "renderTrigger" | "selectingMessages">;
  mobileModelControls?: Parameters<typeof ModelControls>[0];
  activeEditorFile?: Parameters<typeof ActiveEditorFileSuggestion>[0];
  isDragging?: boolean;
  isInternalDrag?: boolean;
  mobileShell?: ReturnType<typeof createMobileComposerShell>;
  mobileHolders?: Partial<Pick<MobileComposerHolders, "controlsPanelOpen" | "attachMenuOpen" | "systemPickerOpen" | "draftPickerOpen" | "referencePickerOpen" | "promptHistorySearchOpen">>;
  ref?: (view: ViewRef | null) => void;
  dropZoneRef?: (view: ViewRef | null) => void;
  dictationHeightHostRef?: (view: ViewRef | null) => void;
  onFileDragEnter?: ViewProps["onFileDragEnter"];
  onFileDragLeave?: ViewProps["onFileDragLeave"];
  onReading?: Parameters<typeof FileDropZone>[0]["onReading"];
  onFiles?: Parameters<typeof FileDropZone>[0]["onFiles"];
  composerTopRows?: JSX.Element;
  contextRows?: JSX.Element;
  mobileModelAgentRow?: JSX.Element;
  testID?: string;
};

const noop = () => undefined;

const pillContent = (message: string, filenames: readonly string[]) =>
  withAttachmentChips(message, filenames, "pill", undefined, { attachmentCitationRanges: findAttachmentCitationRanges(message, [...filenames]) });

function FocusRelease(props: { onRelease: () => void }) {
  cleanup(props.onRelease);
  return null;
}

function ComposerForm(props: ComposerFormProps) {
  const insets = safeAreaInsets();
  const parentWidth = signal(0);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const shell = () => props.isMobile ? props.mobileShell : undefined;
  // React's --oc-app-bottom-safe (styles/mobile.css): Android keeps clear of its navigation bar, iOS
  // takes half the home indicator's inset, at least 16 px on both.
  // The in-browser page has no shell padding (the token is Capacitor-only), so the form's own 16 stands.
  const appBottomSafe = () => platform.os === "web" ? 0 : Math.max(16, platform.os === "android" ? insets().bottom : insets().bottom * 0.5);
  effect(() => {
    const current = shell();
    if (!current) return;
    return current.hold(() => ({
      ...props.mobileHolders,
      promptHistorySearchOpen: props.mobileHolders?.promptHistorySearchOpen ?? props.historySearchOpen === true,
      isDragging: props.isDragging === true,
      choicePending: props.largeTextPasteOffer != null,
    }));
  });
  traceComposerFormRenders(props);
  const expanded = () => Boolean(props.expansion);
  const selection = () => props.messageSelectionActive ? props.sessionId : null;
  const canQueueFollowUp = () => !props.pendingFirstSend && props.hasContent && Boolean(props.sessionId)
    && !props.isBtwActive && !props.isPageWaiting && props.inputMode === "normal"
    && Boolean(props.sessionBusy || props.autoReviewRunning) && !props.localCommand;
  const showsDraftTargets = computed(() => !props.mobileComment && Boolean(props.draftTargets));
  const canSend = () => props.canSend && !(props.draftTargets?.showSelectors && props.unavailableDraftMachine);
  const hideDocks = () => Boolean(props.newSessionDraftOpen || props.isBtwActive || props.isBtwPanelVisible || props.historySearchOpen);
  const radius = () => `${props.radius}px`;
  const directory = () => props.directory ?? undefined;
  const footer = computed(() => props.footer);
  const modelControlsProps = computed(() => footer().modelControlsProps);
  const goalProps = computed(() => footer().goalProps);
  const dragging = computed(() => props.isDragging === true);
  const btwPanel = computed(() => (props.sessionId ? props.btwPanel : undefined));
  const column = () => {
    const padding = composerColumnPadding(windowSize().width, comingChatWidth(parentWidth()));
    return { maxWidth: props.columnMaxWidth ?? inputColumnWidth(), paddingHorizontal: props.columnPadding ?? padding };
  };
  const mobilePill = () => props.isMobile && !(props.mobileComposerExpanded ?? shell()?.expanded() ?? false) && !props.isBtwActive;
  const editorEnabled = () => Boolean(props.sessionId || props.newSessionDraftOpen);
  const placeholder = () => props.isBtwActive ? t("chat.btw.mainComposerPlaceholder")
    : !editorEnabled() ? t("chat.chatInput.placeholder.selectSession")
    : props.inputMode === "shell" ? t("chat.chatInput.placeholder.shell")
    : t(props.useCompactChatPlaceholder ? "chat.chatInput.placeholder.chatCompact" : "chat.chatInput.placeholder.chat");
  const footerHeight = signal(0);
  const hideEditorRows = () => Boolean((props.desktopDictating || (props.desktopDictation && props.recordingActive)) && !props.isMobile && !props.isBtwActive);
  const editorRowsHidden = () => hideEditorRows() || Boolean(props.mobileDictationVisible);
  const footerEscape = () => Boolean(props.isBtwActive && !props.hasOpenDropdown && !props.isEditorComposing);
  const composerVariant = () => selection() && !props.recordingActive ? null
    : props.mobileComment ? "comment"
    : mobilePill() ? "pill"
    : "editor";
  effect(() => props.onEditorShown?.(composerVariant() === "editor"));
  const editorMinHeight = () => {
    const height = props.dictationContentHeight;
    return height != null && !expanded() ? Math.min(height, props.dictationHeightLimit ?? height) : undefined;
  };
  return (
    <View
      testID={props.testID} ref={props.ref}
      onLayout={({ bounds }) => parentWidth.set(bounds.size.width)}
      class={`relative w-full ${expanded() ? props.expansion === "desktop" ? "flex h-full min-h-0 flex-1 flex-col pt-4" : "h-full min-h-0 flex-col pt-2" : ""}`}
      style={{ paddingBottom: props.isMobile ? props.keyboardOpen ? scaled(12) : scaled(16) + appBottomSafe() : scaled(16), marginBottom: props.isMobile ? props.inputBarOffset ?? 0 : 0 }}
      onFocusIn={props.claimAttachmentSlot}
      onTouchStartCapture={() => props.claimAttachmentSlot?.()}
      onContextMenu={props.invalidateLargePasteGesture}
    >
      <If when={props.draftPresentation}>
        {(draft) => (
          <View testID={id("draft-title")} class={`mx-auto mb-7 w-full ${props.draftTargets?.presentationClassName ?? ""}`} style={column()}>
            {/* A View, not a Text: the title is a row of texts and the project's button, and texts inherit
                the heading's style from a view around them, not across an inline view inside a text. */}
            <View role="header" accessibilityLabel={draftTitleLabel(draft().heading, draft().projectLabel ?? null)} class="w-full items-center text-center text-2xl font-normal tracking-tight text-foreground md:text-3xl">
              {renderDraftTitle(draft().heading, draft().projectLabel ?? null)}
            </View>
          </View>
        )}
      </If>
      <View class={`relative mx-auto w-full overflow-visible ${expanded() ? "flex min-h-0 flex-1 flex-col" : ""}`} style={column()}>
        {() => {
          let targets = showsDraftTargets() ? untracked(() => props.draftTargets) : undefined;
          if (!targets) return null;
          const first = targets;
          const live = liveProps(() => (targets = props.draftTargets ?? targets) ?? first);
          return <ComposerDraftTargets {...live} isVSCode={props.isVSCode} isMobile={props.isMobile} testID={id("targets")} />;
        }}
        {() => {
          const session = selection();
          return session ? (
            <MessageSelectionBar
              {...props.selectionBar} sessionId={session} directory={props.selectionDirectory ?? props.directory}
              isMobile={props.isMobile} radius={radius()} testID={id("selection")}
            />
          ) : null;
        }}
        <View class={`${props.isMobile ? "relative" : ""} ${expanded() ? "flex min-h-0 flex-1 flex-col" : ""} ${selection() ? "hidden" : ""}`}>
          {() => {
            const comment = composerVariant() === "comment" ? props.mobileComment : undefined;
            return comment ? <Each of={[comment.draft.generation]}>{() => <MobileCommentComposer {...comment} testID={id("comment")} />}</Each> : null;
          }}
          {composerVariant() === "pill" ? (
            <MobilePillComposer
              {...props.pill} messageContent={pillContent(props.pill.message, props.attachmentFilenames ?? [])}
              sessionId={props.sessionId} newSessionDraftOpen={props.newSessionDraftOpen} hasContent={props.hasContent && !props.pendingFirstSend}
              isVSCode={props.isVSCode} canAbort={props.canAbort} canQueueFollowUp={canQueueFollowUp()} offline={props.offline}
              topRow={props.composerTopRows} attachments={props.contextRows ? <View class="px-3 pt-1">{props.contextRows}</View> : null}
              bottomRow={props.mobileModelAgentRow} onExpand={props.onExpandMobile} mobileShell={shell()} onPrimaryAction={props.onPrimaryAction}
              onPickLocalFiles={props.onPickLocalFiles} onAbort={props.onAbort} testID={id("pill")}
            />
          ) : null}
          <If when={composerVariant() === "editor"}>
            <View {...props.autocomplete?.frame} class={`relative ${expanded() ? "flex min-h-0 flex-1 flex-col" : ""}`}>
              <If when={props.largeTextPasteOffer}>
                {(offer) => <Each of={[offer().id]}>{() => <LargeTextPasteChoice testID={id("paste-choice")} kind={offer().kind} takeFocus={!props.isMobile} expanded={expanded()}
                  onChoose={(action: "inline" | "attach", explicitlyChosen: boolean) => offer().resolve(action, explicitlyChosen)}
                  onTypeThrough={(text: string) => offer().resolve("inline", true, text)}
                />}</Each>}
              </If>
              <If when={props.autocomplete}>
                {(autocomplete) => <ComposerAutocompletePopups
                  {...liveProps(autocomplete)} onSessionSelect={props.isVSCode ? undefined : autocomplete().onSessionSelect}
                  onExtensionMentionSelect={props.isVSCode || props.isBtwActive ? undefined : autocomplete().onExtensionMentionSelect}
                  currentSessionId={props.sessionId}
                />}
              </If>
              <View class={`flex flex-col ${expanded() ? "relative min-h-0 flex-1" : ""}`} style={{ borderRadius: props.radius }}>
                <View class={expanded() ? "absolute inset-x-0 bottom-0 h-0" : "relative h-0"}>
                  {props.historySearchOpen && props.historySearch ? <PromptHistorySearchPanel {...props.historySearch} testID={id("history")} /> : null}
                </View>
                <FileDropZone
                  testID={id("surface")} ref={props.dropZoneRef}
                   class={`relative flex flex-col overflow-visible bg-oc-composer-background text-oc-composer-foreground ${expanded() ? "min-h-0 flex-1" : ""} ${props.isDragging ? "ring-2 ring-primary ring-offset-2" : props.isMobile ? RAISED_SHADOW : RAISED_ELEVATION}`}
                  style={{ borderRadius: props.radius }} onFileDragEnter={(event) => { props.claimAttachmentSlot?.(); props.onFileDragEnter?.(event); }}
                  onFileDragLeave={props.onFileDragLeave} onReading={props.onReading} onFiles={props.onFiles}
                >
                  {!dragging() ? (
                    <View class="hidden pointer-events-none absolute inset-0 bg-gradient-to-b from-foreground/1 to-transparent to-50% dark:flex" style={{ borderRadius: props.radius }} />
                  ) : null}
                  {dragging() ? (
                    <View testID={id("drop")} class="absolute inset-0 z-50 items-center justify-center rounded-xl bg-background/90">
                      <Button testID={id("attach-drop")} size="icon" variant="ghost" class="mt-0.5 h-auto w-auto p-0" onPress={props.onPickLocalFiles} accessibilityLabel={t("chat.chatInput.actions.attachFiles")}>
                        <Icon name="attachment-2" class={props.footer.iconSizeClass} />
                      </Button>
                      <Text class={`mt-3.5 text-center ${typography("ui-label")} text-muted-foreground`}>
                        {t(props.isInternalDrag ? "chat.chatInput.drop.insertMention" : "chat.chatInput.drop.attachFiles")}
                      </Text>
                    </View>
                  ) : null}
                  <View class={`relative flex flex-col ${expanded() ? "min-h-0 flex-1" : ""}`}>
                    <View class={`overflow-hidden ${expanded() ? "flex min-h-0 flex-1 flex-col" : ""} ${editorRowsHidden() ? "pointer-events-none opacity-0" : ""}`} accessibilityElementsHidden={editorRowsHidden()}>
                      {props.parallel?.parallel.isActive ? <ParallelComposerStrip {...props.parallel} /> : null}
                      {props.composerTopRows}
                      {props.isVSCode && !props.isBtwActive ? (
                        <View class="relative z-10 flex-row flex-wrap items-center gap-1 px-3 pt-1">
                          <ActiveEditorFileSuggestion {...props.activeEditorFile} isVSCodeRuntime />
                        </View>
                      ) : null}
                      {() => {
                        const rows = props.contextRows;
                        return rows ? <View class="relative z-10 px-1.5">{rows}</View> : null;
                      }}
                      <View
                        ref={props.dictationHeightHostRef}
                        onFocusIn={() => {
                          trace("chat-focus", "composer-focus-in", { t: Date.now() });
                          shell()?.onFocusChange(true);
                        }}
                        onFocusOut={() => {
                          trace("chat-focus", "composer-focus-out", { t: Date.now() });
                          shell()?.onFocusChange(false);
                        }}
                        class={`relative overflow-hidden ${expanded() ? "flex min-h-0 flex-1 flex-col" : ""}`}
                        style={{ minHeight: editorMinHeight() }}
                      >
                        <FocusRelease onRelease={() => shell()?.onFocusChange(false)} />
                        {props.editorSlot ?? (
                          <If when={props.editor}>
                            {(editor) => (
                              <ComposerEditor
                                testID="chat-input" placeholder={placeholder()} editable={editorEnabled()}
                                value={editor().value}
                                valueRevision={editor().valueRevision}
                                historyRevision={editor().historyRevision}
                                onChange={editor().onChange}
                                onSelectionChange={editor().onSelectionChange}
                                onKeyDown={editor().onKeyDown}
                                interceptKeys={editor().interceptKeys}
                                onFocus={editor().onFocus}
                                onBlur={editor().onBlur}
                                onPaste={editor().onPaste}
                                languageContext={editor().languageContext}
                                contentClassName={editor().contentClassName}
                                ref={editor().ref}
                                aria-label={editor()["aria-label"]}
                                autoCorrect={props.editorAutoCorrect ?? (props.isMobile ? "on" : "off")}
                                autoCapitalize={props.isMobile ? "sentences" : "none"}
                                returnKeySends={props.isMobile && props.mobileReturnKeySends === true}
                                spellCheck={props.isMobile || props.inputSpellcheckEnabled === true} fillContainer={expanded()}
                                maxLines={props.isMobile ? MAX_MOBILE_COMPOSER_LINES : MAX_VISIBLE_COMPOSER_LINES}
                                class={`relative z-10 ps-3 ${expanded() ? `h-full min-h-0 ${props.isMobile ? "py-2.5" : "py-4"}` : `min-h-[52px] pt-4 ${props.isMobile ? "pb-2.5" : "pb-2"}`} ${props.inputMode === "shell" ? "font-mono" : "text-sm leading-5"}`}
                              />
                            )}
                          </If>
                        )}
                      </View>
                    </View>
                    <View onLayout={({ bounds }) => footerHeight.set(bounds.size.height)} class={hideEditorRows() ? "pointer-events-none opacity-0" : ""} accessibilityElementsHidden={hideEditorRows()} captureKeys={footerEscape() ? ["Escape"] : undefined} onKeyDown={(event) => {
                      if (footerEscape() && event.key === "Escape") props.onExitBtw?.();
                    }}>
                      <ComposerFooter
                        testID={id("footer")} isMobile={props.isMobile} isVSCode={props.isVSCode}
                        sessionId={props.sessionId} directory={directory()} newSessionDraftOpen={props.newSessionDraftOpen}
                        radius={radius()} canSend={canSend()} canAbort={props.canAbort} canQueueFollowUp={canQueueFollowUp()} offline={props.offline}
                        hasContent={props.hasContent} dictationActive={props.mobileShell ? props.mobileShell.dictationActive() : footer().dictationActive} attachGuests={props.isMobile ? [] : footer().attachGuests}
                        onPrimaryAction={props.onPrimaryAction} onAbort={props.onAbort} onPickLocalFiles={props.onPickLocalFiles}
                        isBtw={props.isBtwActive}
                        onRunInParallel={!props.isMobile && !props.isBtwActive && !props.columnPinned ? props.onRunInParallel : undefined}
                        messageLength={footer().messageLength}
                        footerPaddingClass={footer().footerPaddingClass}
                        footerGapClass={footer().footerGapClass}
                        footerIconButtonClass={footer().footerIconButtonClass}
                        iconSizeClass={footer().iconSizeClass}
                        sendIconSizeClass={footer().sendIconSizeClass}
                        stopIconSizeClass={footer().stopIconSizeClass}
                        permissionMode={footer().permissionMode}
                        isPermissionAutoAcceptInteractive={footer().isPermissionAutoAcceptInteractive}
                        permissionModesLock={footer().permissionModesLock}
                        onOpenSettings={footer().onOpenSettings}
                        onOpenGitHubPicker={footer().onOpenGitHubPicker}
                        repositoryProvider={footer().repositoryProvider}
                        trackerPickers={footer().trackerPickers}
                        onOpenGuestAttach={footer().onOpenGuestAttach}
                        onOpenAttachSheet={footer().onOpenAttachSheet}
                        onCyclePermissionMode={footer().onCyclePermissionMode}
                        onStartDictation={footer().onStartDictation}
                        onDictationInsert={footer().onDictationInsert}
                        onDictationInsertAndSend={footer().onDictationInsertAndSend}
                        onDictationSendStart={footer().onDictationSendStart}
                        onDictationStart={footer().onDictationStart}
                        onDictationContentHeightChange={footer().onDictationContentHeightChange}
                        onDictationActiveChange={footer().onDictationActiveChange}
                        escapeStops={footer().escapeStops}
                        followUpBehavior={footer().followUpBehavior}
                        modelSessionId={footer().modelSessionId}
                        btwSelection={footer().btwSelection}
                        btwModelSelectorOpen={footer().btwModelSelectorOpen}
                        onBtwModelSelectorOpenChange={footer().onBtwModelSelectorOpenChange}
                        pinnedSelection={footer().pinnedSelection}
                        parallelRun={footer().parallelRun}
                        waitingForOpenCode={footer().waitingForOpenCode}
                        dictationSupported={footer().dictationSupported}
                        dictationShortcut={footer().dictationShortcut}
                        dictationProps={footer().dictationProps} dictationOverlayOutside={props.desktopDictation !== undefined}
                        modelControlsProps={modelControlsProps()}
                        goalProps={goalProps()}
                        sendLabel={footer().sendLabel}
                      />
                    </View>
                    {props.mobileModelAgentRow}
                  </View>
                  {!props.isMobile && !props.isBtwActive && props.desktopDictation ? (
                    <ComposerDictation {...props.desktopDictation} footerHeight={footerHeight()} isMobile={false} radius={radius()} renderTrigger={false} selectingMessages={Boolean(selection())} />
                  ) : null}
                   {!dragging() && props.isMobile ? (
                     <>
                      <TopLight testID={id("top-light")} radius={props.radius} class="bg-white/70 dark:top-[0.5px] dark:h-[0.5px] dark:bg-white/4" />
                      <Edge radius={props.radius} outside class="border-oc-elevation-ring dark:border-black/55" />
                      <View class="hidden pointer-events-none absolute inset-0 dark:flex">
                        <Edge radius={props.radius} class="border-oc-elevation-ring" />
                      </View>
                    </>
                  ) : null}
                </FileDropZone>
              </View>
            </View>
          </If>
          {props.isMobile && !props.isBtwActive && !props.mobileComment && (!selection() || props.recordingActive) && props.mobileDictation ? (
            <ComposerDictation {...props.mobileDictation} isMobile radius={radius()} renderTrigger={false} selectingMessages={Boolean(selection())} />
          ) : null}
        </View>
        {props.isMobile && !props.isBtwActive && props.mobileModelControls ? <ModelControls {...props.mobileModelControls} className="hidden" /> : null}
      </View>
      {props.draftPresentation && props.draftTargets?.selectedProject && props.draftTargets.selectedProject.kind !== "chat" && props.presetChips ? (
        <View class="mx-auto mt-4 w-full" style={column()}><DraftPresetChips {...props.presetChips} class={props.draftTargets.presentationClassName} /></View>
      ) : null}
      {() => <PermissionDock {...props.permissionDock} offline={props.offline} sessionId={props.sessionId} directory={directory()} hidden={hideDocks()} />}
      {() => <FormDock {...props.formDock} sessionId={props.sessionId} directory={directory()} hidden={hideDocks() || props.hasPendingPermission === true} />}
      {() => {
        const panel = btwPanel();
        return panel ? <BtwPanel {...panel} parentSessionId={props.sessionId ?? ""} hidden={!props.isBtwPanelVisible} onExit={props.onExitBtw ?? noop} /> : null;
      }}
    </View>
  );
}

export function renderComposerForm(props: ComposerFormProps) {
  return <ComposerForm {...props} />;
}
