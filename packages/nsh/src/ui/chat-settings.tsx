import { signal, Text, View } from "nsh";

import { canCopyImageToClipboard } from "@/components/chat/message/imageExportTarget";
import { openClassificationProviders } from "@/components/sections/classification/classifierSources";
import type { ChatSettingsTab } from "@/components/sections/openchamber/chatSettingsTabs";
import { MAX_INPUT_HISTORY_LIMIT, MIN_INPUT_HISTORY_LIMIT, isInputHistoryLimit } from "@/lib/inputHistoryScope";
import type { InputHistoryScope } from "@/lib/inputHistoryScope";
import { deleteMessageSearchIndex, readMessageSearchStatus } from "@/lib/messageSearch";
import { updateDesktopSettings } from "@/lib/persistence";
import type { FollowUpBehavior } from "@/stores/messageQueueStore";
import { useEnterpriseMode } from "@/stores/useEnterprisePolicyStore";
import { useUIStore } from "@/stores/useUIStore";
import type { ChatWidth, DocumentAttachBehavior, ImageExportTarget, LargeTextPasteBehavior } from "@/stores/useUIStore";

import { t, translate } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { JevAccessNote } from "./jev-access-note";
import { MessageSearchSettings } from "./message-search-settings";
import { NumberInput } from "./number-input/number-input";
import { SelectionQuickRepliesField } from "./selection-quick-replies-field";
import { SessionGoalAuditTimeoutField, SessionGoalCheckerField, SessionGoalMaxTurnsField } from "./session-goal-checker-field";
import {
  SETTINGS_NUMBER_INPUT_CLASS,
  SETTINGS_NUMBER_STEPPER_ROW_CLASS,
  SETTINGS_NUMBER_UNIT_CLASS,
  SETTINGS_OPTION_STACK_CLASS,
  SettingsCheckboxRow,
  SettingsChipGroup,
  SettingsControlGroup,
  SettingsFieldRow,
  SettingsNewBadge,
  SettingsRadioGroup,
  SettingsRadioOption,
  SettingsSection,
} from "./settings-section";
import { SortableTabsStrip } from "./sortable-tabs-strip";

export type ChatSettingsInputHistory = {
  scope: InputHistoryScope;
  entryLimit: number;
  applyScope: (scope: InputHistoryScope) => void;
  applyEntryLimit: (limit: number) => void;
};

export type ChatSettingsProps = {
  tab?: ChatSettingsTab;
  onTabChange?: (tab: ChatSettingsTab) => void;
  isMobile?: boolean;
  followUpBehavior?: FollowUpBehavior;
  setFollowUpBehavior?: (behavior: FollowUpBehavior) => void;
  inputHistory?: ChatSettingsInputHistory;
  jevAvailable?: boolean;
  chatSettingsTabAnchors?: (tab: ChatSettingsTab) => string[];
  testID?: string;
};

type ChipOption<T extends string> = { id: T; labelKey: I18nKey };

const USER_MESSAGE_RENDERING_OPTIONS: ChipOption<"markdown" | "plain">[] = [
  { id: "markdown", labelKey: "settings.openchamber.visual.option.userMessageRendering.markdown.label" },
  { id: "plain", labelKey: "settings.openchamber.visual.option.userMessageRendering.plain.label" },
];

const MERMAID_RENDERING_OPTIONS: ChipOption<"svg" | "ascii">[] = [
  { id: "svg", labelKey: "settings.openchamber.visual.option.mermaidRendering.svg.label" },
  { id: "ascii", labelKey: "settings.openchamber.visual.option.mermaidRendering.ascii.label" },
];

const DIFF_LAYOUT_OPTIONS: ChipOption<"dynamic" | "inline" | "side-by-side">[] = [
  { id: "dynamic", labelKey: "settings.openchamber.visual.option.diffLayout.dynamic.label" },
  { id: "inline", labelKey: "settings.openchamber.visual.option.diffLayout.inline.label" },
  { id: "side-by-side", labelKey: "settings.openchamber.visual.option.diffLayout.sideBySide.label" },
];

const CHAT_WIDTH_OPTIONS: ChipOption<ChatWidth>[] = [
  { id: "default", labelKey: "settings.openchamber.visual.option.chatWidth.default.label" },
  { id: "wider", labelKey: "settings.openchamber.visual.option.chatWidth.wider.label" },
  { id: "full", labelKey: "settings.openchamber.visual.option.chatWidth.full.label" },
];

const FOLLOW_UP_BEHAVIOR_OPTIONS: ChipOption<FollowUpBehavior>[] = [
  { id: "steer", labelKey: "settings.openchamber.visual.option.followUpBehavior.steer.label" },
  { id: "queue", labelKey: "settings.openchamber.visual.option.followUpBehavior.queue.label" },
];

const QUESTIONS_PLACEMENT_OPTIONS: ChipOption<"popup" | "chat">[] = [
  { id: "popup", labelKey: "settings.openchamber.visual.option.questionsPlacement.popup.label" },
  { id: "chat", labelKey: "settings.openchamber.visual.option.questionsPlacement.chat.label" },
];

const INPUT_HISTORY_SCOPE_OPTIONS: ChipOption<InputHistoryScope>[] = [
  { id: "global", labelKey: "settings.openchamber.visual.option.inputHistoryScope.global.label" },
  { id: "session", labelKey: "settings.openchamber.visual.option.inputHistoryScope.session.label" },
];

const LARGE_TEXT_PASTE_BEHAVIOR_OPTIONS: ChipOption<LargeTextPasteBehavior>[] = [
  { id: "ask", labelKey: "settings.openchamber.visual.option.largeTextPaste.ask.label" },
  { id: "attach", labelKey: "settings.openchamber.visual.option.largeTextPaste.attach.label" },
  { id: "inline", labelKey: "settings.openchamber.visual.option.largeTextPaste.inline.label" },
  { id: "inline-double-paste", labelKey: "settings.openchamber.visual.option.largeTextPaste.inlineDoublePaste.label" },
];

const DOCUMENT_ATTACH_BEHAVIOR_OPTIONS: ChipOption<DocumentAttachBehavior>[] = [
  { id: "ask", labelKey: "settings.openchamber.visual.option.documentAttach.ask.label" },
  { id: "save", labelKey: "settings.openchamber.visual.option.documentAttach.save.label" },
  { id: "convert", labelKey: "settings.openchamber.visual.option.documentAttach.convert.label" },
];

const IMAGE_EXPORT_TARGET_OPTIONS: ChipOption<ImageExportTarget>[] = [
  { id: "file", labelKey: "settings.openchamber.visual.option.imageExportTarget.file.label" },
  { id: "clipboard", labelKey: "settings.openchamber.visual.option.imageExportTarget.clipboard.label" },
  { id: "both", labelKey: "settings.openchamber.visual.option.imageExportTarget.both.label" },
];

const TABS = ["messages", "composer", "assistance"] as const;

const TAB_LABEL = {
  messages: "settings.layout.chat.tab.messages",
  composer: "settings.layout.chat.tab.composer",
  assistance: "settings.layout.chat.tab.assistance",
} as const satisfies Record<ChatSettingsTab, I18nKey>;

const NESTED_OPTION_CLASS = "ps-6";

const chipOptions = <T extends string>(options: ChipOption<T>[]) => options.map((option) => ({ value: option.id, label: translate(option.labelKey) }));

const ui = <T,>(selector: (state: ReturnType<typeof useUIStore.getState>) => T) => select(useUIStore, selector);

const store = () => useUIStore.getState();

function ImagesSection() {
  const imageExportTarget = ui((state) => state.imageExportTarget);
  if (!canCopyImageToClipboard()) return null;
  return (
    <SettingsSection title={t("settings.layout.chat.section.images")} contentClass="gap-3">
      <SettingsFieldRow
        label={t("settings.openchamber.visual.field.imageExportTarget")}
        info={t("settings.openchamber.visual.field.imageExportTargetInfo")}
        settingsItem="chat.image-export"
      >
        <SettingsChipGroup
          value={imageExportTarget()}
          options={chipOptions(IMAGE_EXPORT_TARGET_OPTIONS)}
          onChange={(target: ImageExportTarget) => store().setImageExportTarget(target)}
          accessibilityLabel={t("settings.openchamber.visual.field.imageExportTargetAria")}
        />
      </SettingsFieldRow>
    </SettingsSection>
  );
}

function MessagesTab() {
  const messageSearchEnabled = ui((state) => state.messageSearchEnabled);
  const showReasoningTraces = ui((state) => state.showReasoningTraces);
  const collapsibleThinkingBlocks = ui((state) => state.collapsibleThinkingBlocks);
  const expandReasoningWhileStreaming = ui((state) => state.expandReasoningWhileStreaming);
  const showToolFileIcons = ui((state) => state.showToolFileIcons);
  const keepEarlierReplies = ui((state) => state.keepEarlierReplies);
  const keepStepNotes = ui((state) => state.keepStepNotes);
  const expandAllSteps = ui((state) => state.expandAllSteps);
  const showTurnChangedFiles = ui((state) => state.showTurnChangedFiles);
  const chatWidth = ui((state) => state.chatWidth);
  const promptNavigatorEnabled = ui((state) => state.promptNavigatorEnabled);
  const collapsibleUserMessages = ui((state) => state.collapsibleUserMessages);
  const stickyUserHeader = ui((state) => state.stickyUserHeader);
  const showSplitAssistantMessageActions = ui((state) => state.showSplitAssistantMessageActions);
  const userMessageRenderingMode = ui((state) => state.userMessageRenderingMode);
  const mermaidRenderingMode = ui((state) => state.mermaidRenderingMode);
  const diffLayoutPreference = ui((state) => state.diffLayoutPreference);
  const codeBlockLineWrap = ui((state) => state.codeBlockLineWrap);
  const tableCellWrap = ui((state) => state.tableCellWrap);
  const copyMessagesAsPlainText = ui((state) => state.copyMessagesAsPlainText);

  return (
    <>
      <SettingsSection title={t("settings.layout.chat.section.activity")} contentClass="gap-3">
        <View class={SETTINGS_OPTION_STACK_CLASS}>
          <SettingsCheckboxRow
            checked={showReasoningTraces()}
            onChange={(enabled: boolean) => store().setShowReasoningTraces(enabled)}
            label={t("settings.openchamber.visual.field.showReasoningTraces")}
            ariaLabel={t("settings.openchamber.visual.field.showReasoningTracesAria")}
            settingsItem="chat.reasoning-traces"
          />
          {showReasoningTraces() ? (
            <SettingsCheckboxRow
              checked={collapsibleThinkingBlocks()}
              onChange={(enabled: boolean) => store().setCollapsibleThinkingBlocks(enabled)}
              label={t("settings.openchamber.visual.field.collapsibleThinkingBlocks")}
              ariaLabel={t("settings.openchamber.visual.field.collapsibleThinkingBlocksAria")}
              class={NESTED_OPTION_CLASS}
            />
          ) : null}
          {showReasoningTraces() && collapsibleThinkingBlocks() ? (
            <SettingsCheckboxRow
              checked={expandReasoningWhileStreaming()}
              onChange={(enabled: boolean) => store().setExpandReasoningWhileStreaming(enabled)}
              label={t("settings.openchamber.visual.field.expandReasoningWhileStreaming")}
              ariaLabel={t("settings.openchamber.visual.field.expandReasoningWhileStreamingAria")}
              info={t("settings.openchamber.visual.field.expandReasoningWhileStreamingInfo")}
              class={NESTED_OPTION_CLASS}
            />
          ) : null}
          <SettingsCheckboxRow
            checked={showToolFileIcons()}
            onChange={(enabled: boolean) => {
              store().setShowToolFileIcons(enabled);
              void updateDesktopSettings({ showToolFileIcons: enabled });
            }}
            label={t("settings.openchamber.visual.field.showToolFileIcons")}
            ariaLabel={t("settings.openchamber.visual.field.showToolFileIconsAria")}
            settingsItem="chat.tool-file-icons"
          />
          <SettingsCheckboxRow
            checked={keepEarlierReplies()}
            onChange={(enabled: boolean) => {
              store().setKeepEarlierReplies(enabled);
              void updateDesktopSettings({ keepEarlierReplies: enabled });
            }}
            label={t("settings.openchamber.visual.field.keepEarlierReplies")}
            ariaLabel={t("settings.openchamber.visual.field.keepEarlierReplies")}
            info={t("settings.openchamber.visual.field.keepEarlierRepliesInfo")}
            settingsItem="chat.keep-earlier-replies"
          />
          <SettingsCheckboxRow
            checked={keepStepNotes()}
            onChange={(enabled: boolean) => {
              store().setKeepStepNotes(enabled);
              void updateDesktopSettings({ keepStepNotes: enabled });
            }}
            label={t("settings.openchamber.visual.field.keepStepNotes")}
            ariaLabel={t("settings.openchamber.visual.field.keepStepNotes")}
            info={t("settings.openchamber.visual.field.keepStepNotesInfo")}
            settingsItem="chat.keep-step-notes"
          />
          <SettingsCheckboxRow
            checked={expandAllSteps()}
            onChange={(enabled: boolean) => {
              store().setExpandAllSteps(enabled);
              void updateDesktopSettings({ expandAllSteps: enabled });
            }}
            label={t("settings.openchamber.visual.field.expandAllSteps")}
            ariaLabel={t("settings.openchamber.visual.field.expandAllSteps")}
            info={t("settings.openchamber.visual.field.expandAllStepsInfo")}
            settingsItem="chat.expand-all-steps"
          />
          <SettingsCheckboxRow
            checked={showTurnChangedFiles()}
            onChange={(enabled: boolean) => {
              store().setShowTurnChangedFiles(enabled);
              void updateDesktopSettings({ showTurnChangedFiles: enabled });
            }}
            label={t("settings.openchamber.visual.field.showTurnChangedFiles")}
            ariaLabel={t("settings.openchamber.visual.field.showTurnChangedFilesAria")}
            settingsItem="chat.changed-files"
          />
        </View>
      </SettingsSection>

      <SettingsSection title={t("settings.layout.chat.section.reading")} settingsItem="chat.message-appearance" contentClass="gap-3">
        <SettingsFieldRow
          label={t("settings.openchamber.visual.field.chatWidth")}
          info={t("settings.openchamber.visual.field.chatWidthInfo")}
          settingsItem="chat.width"
        >
          <SettingsChipGroup
            value={chatWidth()}
            options={chipOptions(CHAT_WIDTH_OPTIONS)}
            onChange={(width: ChatWidth) => store().setChatWidth(width)}
            accessibilityLabel={t("settings.openchamber.visual.field.chatWidth")}
          />
        </SettingsFieldRow>
        <View class={SETTINGS_OPTION_STACK_CLASS}>
          <SettingsCheckboxRow
            checked={collapsibleUserMessages()}
            onChange={(enabled: boolean) => {
              store().setCollapsibleUserMessages(enabled);
              void updateDesktopSettings({ collapsibleUserMessages: enabled });
            }}
            label={t("settings.openchamber.visual.field.collapsibleUserMessages")}
            ariaLabel={t("settings.openchamber.visual.field.collapsibleUserMessagesAria")}
            settingsItem="chat.collapsible-user-messages"
          />
          <SettingsCheckboxRow
            checked={stickyUserHeader()}
            onChange={(enabled: boolean) => {
              store().setStickyUserHeader(enabled);
              void updateDesktopSettings({ stickyUserHeader: enabled });
            }}
            label={t("settings.openchamber.visual.field.stickyUserHeader")}
            ariaLabel={t("settings.openchamber.visual.field.stickyUserHeaderAria")}
            settingsItem="chat.sticky-user-header"
          />
          <SettingsCheckboxRow
            checked={promptNavigatorEnabled()}
            onChange={(enabled: boolean) => {
              store().setPromptNavigatorEnabled(enabled);
              void updateDesktopSettings({ promptNavigatorEnabled: enabled });
            }}
            label={t("settings.openchamber.visual.field.promptNavigatorEnabled")}
            ariaLabel={t("settings.openchamber.visual.field.promptNavigatorEnabledAria")}
            settingsItem="chat.prompt-navigator"
          />
          <SettingsCheckboxRow
            checked={showSplitAssistantMessageActions()}
            onChange={(enabled: boolean) => {
              store().setShowSplitAssistantMessageActions(enabled);
              void updateDesktopSettings({ showSplitAssistantMessageActions: enabled });
            }}
            label={t("settings.openchamber.visual.field.showSplitAssistantMessageActions")}
            ariaLabel={t("settings.openchamber.visual.field.showSplitAssistantMessageActionsAria")}
            info={t("settings.openchamber.visual.field.showSplitAssistantMessageActionsTooltip")}
            settingsItem="chat.inline-assistant-actions"
          />
        </View>
      </SettingsSection>

      <SettingsSection title={t("settings.layout.chat.section.formatting")} contentClass="gap-3">
        <View>
          <SettingsFieldRow label={t("settings.openchamber.visual.section.userMessageRendering")} settingsItem="chat.user-message-rendering">
            <SettingsChipGroup
              value={userMessageRenderingMode() === "markdown" ? "markdown" : "plain"}
              options={chipOptions(USER_MESSAGE_RENDERING_OPTIONS)}
              onChange={(mode: "markdown" | "plain") => {
                store().setUserMessageRenderingMode(mode);
                void updateDesktopSettings({ userMessageRenderingMode: mode });
              }}
              accessibilityLabel={t("settings.openchamber.visual.section.userMessageRenderingAria")}
            />
          </SettingsFieldRow>
          <SettingsFieldRow label={t("settings.openchamber.visual.section.mermaidRendering")} settingsItem="chat.mermaid-rendering">
            <SettingsChipGroup
              value={mermaidRenderingMode()}
              options={chipOptions(MERMAID_RENDERING_OPTIONS)}
              onChange={(mode: "svg" | "ascii") => {
                store().setMermaidRenderingMode(mode);
                void updateDesktopSettings({ mermaidRenderingMode: mode });
              }}
              accessibilityLabel={t("settings.openchamber.visual.section.mermaidRenderingAria")}
            />
          </SettingsFieldRow>
          <SettingsFieldRow label={t("settings.openchamber.visual.section.diffLayout")} settingsItem="chat.diff-layout">
            <SettingsChipGroup
              value={diffLayoutPreference()}
              options={chipOptions(DIFF_LAYOUT_OPTIONS)}
              onChange={(mode: "dynamic" | "inline" | "side-by-side") => store().setDiffLayoutPreference(mode)}
              accessibilityLabel={t("settings.openchamber.visual.section.diffLayoutAria")}
            />
          </SettingsFieldRow>
        </View>
        <View class={SETTINGS_OPTION_STACK_CLASS}>
          <SettingsCheckboxRow
            checked={codeBlockLineWrap()}
            onChange={(enabled: boolean) => store().setCodeBlockLineWrap(enabled)}
            label={t("settings.openchamber.visual.field.codeBlockLineWrap")}
            ariaLabel={t("settings.openchamber.visual.field.codeBlockLineWrapAria")}
            settingsItem="chat.code-block-line-wrap"
          />
          <SettingsCheckboxRow
            checked={tableCellWrap()}
            onChange={(enabled: boolean) => store().setTableCellWrap(enabled)}
            label={t("settings.openchamber.visual.field.tableCellWrap")}
            ariaLabel={t("settings.openchamber.visual.field.tableCellWrapAria")}
            info={t("settings.openchamber.visual.field.tableCellWrapInfo")}
            settingsItem="chat.table-cell-wrap"
          />
          <SettingsCheckboxRow
            checked={copyMessagesAsPlainText()}
            onChange={(enabled: boolean) => store().setCopyMessagesAsPlainText(enabled)}
            label={t("settings.openchamber.visual.field.copyMessagesAsPlainText")}
            ariaLabel={t("settings.openchamber.visual.field.copyMessagesAsPlainTextAria")}
            info={t("settings.openchamber.visual.field.copyMessagesAsPlainTextInfo")}
            settingsItem="chat.copy-plain-text"
          />
        </View>
      </SettingsSection>

      <ImagesSection />

      <MessageSearchSettings
        messageSearchEnabled={messageSearchEnabled()}
        setMessageSearchEnabled={(enabled) => store().setMessageSearchEnabled(enabled)}
        readMessageSearchStatus={readMessageSearchStatus}
        deleteMessageSearchIndex={deleteMessageSearchIndex}
      />
    </>
  );
}

function ComposerTab(outer: { settings: ChatSettingsProps }) {
  const props = outer.settings;
  const enterToSend = ui((state) => state.enterToSend);
  const enterToSendConfigured = ui((state) => state.enterToSendConfigured);
  const mobileReturnKeySends = ui((state) => state.mobileReturnKeySends);
  const largeTextPasteBehavior = ui((state) => state.largeTextPasteBehavior);
  const documentAttachBehavior = ui((state) => state.documentAttachBehavior);
  const allowPromptingSubagentSessions = ui((state) => state.allowPromptingSubagentSessions);
  const attachmentSaveMode = ui((state) => state.attachmentSaveMode);
  const snippetPickerEnabled = ui((state) => state.snippetPickerEnabled);
  const keepModelOnAgentSwitch = ui((state) => state.keepModelOnAgentSwitch);
  const inputSpellcheckEnabled = ui((state) => state.inputSpellcheckEnabled);
  const questionsInChat = ui((state) => state.questionsInChat);
  const ownFollowUp = signal<FollowUpBehavior>("queue");
  const followUpBehavior = () => props.followUpBehavior ?? ownFollowUp();
  const setFollowUpBehavior = (behavior: FollowUpBehavior) => {
    ownFollowUp.set(behavior);
    props.setFollowUpBehavior?.(behavior);
  };
  const isMobile = () => props.isMobile === true;
  const enterSendSelected = () => (enterToSendConfigured() ? enterToSend() : !isMobile());

  const handleEnterToSendChange = (enabled: boolean) => {
    store().setEnterToSend(enabled);
    store().setEnterToSendConfigured(true);
    void updateDesktopSettings({ enterToSend: enabled, enterToSendConfigured: true });
  };

  const handleInputHistoryLimitChange = (value: number) => {
    const nextLimit = Math.round(value);
    if (!isInputHistoryLimit(nextLimit)) return;
    props.inputHistory?.applyEntryLimit(nextLimit);
    void updateDesktopSettings({ inputHistoryLimit: nextLimit });
  };

  return (
    <>
      <SettingsSection title={t("settings.layout.chat.section.sending")} settingsItem="chat.composer" contentClass="gap-5">
        <SelectionQuickRepliesField testID="chat-settings-selection-quick-replies" />
        <View>
          {isMobile() ? (
            <SettingsCheckboxRow
              checked={mobileReturnKeySends()}
              onChange={(enabled: boolean) => {
                store().setMobileReturnKeySends(enabled);
                void updateDesktopSettings({ mobileReturnKeySends: enabled });
              }}
              label={t("settings.openchamber.visual.field.mobileReturnKeySends")}
              ariaLabel={t("settings.openchamber.visual.field.mobileReturnKeySendsAria")}
              info={t("settings.openchamber.visual.field.mobileReturnKeySendsHint")}
              settingsItem="chat.mobile-return-key-sends"
            />
          ) : (
            <SettingsFieldRow
              label={t("settings.openchamber.visual.field.enterToSend")}
              info={t("settings.openchamber.visual.field.enterToSendHint")}
              settingsItem="chat.enter-to-send"
            >
              <SettingsChipGroup
                value={enterSendSelected() ? "enter" : "modifier"}
                options={[
                  { value: "enter", label: t("settings.openchamber.visual.option.enterToSend.enter.label") },
                  { value: "modifier", label: t("settings.openchamber.visual.option.enterToSend.modifier.label") },
                ]}
                onChange={(value: string) => handleEnterToSendChange(value === "enter")}
                accessibilityLabel={t("settings.openchamber.visual.field.enterToSend")}
              />
            </SettingsFieldRow>
          )}
          <SettingsFieldRow label={t("settings.openchamber.visual.section.followUpBehavior")} settingsItem="chat.follow-up-behavior">
            <SettingsChipGroup
              value={followUpBehavior()}
              options={chipOptions(FOLLOW_UP_BEHAVIOR_OPTIONS)}
              onChange={setFollowUpBehavior}
              accessibilityLabel={t("settings.openchamber.visual.section.followUpBehaviorAria")}
            />
          </SettingsFieldRow>
          <SettingsFieldRow
            label={t("settings.openchamber.visual.field.questionsPlacement")}
            info={t("settings.openchamber.visual.field.questionsPlacementInfo")}
            settingsItem="chat.questions-placement"
          >
            <SettingsChipGroup
              value={questionsInChat() ? "chat" : "popup"}
              options={chipOptions(QUESTIONS_PLACEMENT_OPTIONS)}
              onChange={(value: "popup" | "chat") => store().setQuestionsInChat(value === "chat")}
              accessibilityLabel={t("settings.openchamber.visual.field.questionsPlacement")}
            />
          </SettingsFieldRow>
        </View>
        <SettingsControlGroup
          title={t("settings.openchamber.visual.field.largeTextPaste")}
          info={t("settings.openchamber.visual.field.largeTextPasteHint")}
          settingsItem="chat.large-text-paste"
        >
          <SettingsRadioGroup accessibilityLabel={t("settings.openchamber.visual.field.largeTextPasteAria")}>
            {LARGE_TEXT_PASTE_BEHAVIOR_OPTIONS.map((option) => (
              <SettingsRadioOption
                selected={largeTextPasteBehavior() === option.id}
                onSelect={() => store().setLargeTextPasteBehavior(option.id)}
                label={translate(option.labelKey)}
                ariaLabel={t("settings.openchamber.visual.field.largeTextPasteOptionAria", { option: translate(option.labelKey) })}
              />
            ))}
          </SettingsRadioGroup>
        </SettingsControlGroup>
        <SettingsControlGroup
          title={t("settings.openchamber.visual.field.documentAttach")}
          info={t("settings.openchamber.visual.field.documentAttachHint")}
          settingsItem="chat.document-attach"
        >
          <SettingsRadioGroup accessibilityLabel={t("settings.openchamber.visual.field.documentAttachAria")}>
            {DOCUMENT_ATTACH_BEHAVIOR_OPTIONS.map((option) => (
              <SettingsRadioOption
                selected={documentAttachBehavior() === option.id}
                onSelect={() => store().setDocumentAttachBehavior(option.id)}
                label={translate(option.labelKey)}
                ariaLabel={t("settings.openchamber.visual.field.documentAttachOptionAria", { option: translate(option.labelKey) })}
              />
            ))}
          </SettingsRadioGroup>
        </SettingsControlGroup>
        <SettingsControlGroup
          title={t("settings.openchamber.visual.field.attachmentSaveMode")}
          settingsItem="chat.attachment-save-mode"
        >
          <SettingsRadioGroup accessibilityLabel={t("settings.openchamber.visual.field.attachmentSaveMode")}>
            {(["none", "pasted-images", "all"] as const).map((mode) => (
              <SettingsRadioOption
                selected={attachmentSaveMode() === mode}
                onSelect={() => store().setAttachmentSaveMode(mode)}
                label={t(`settings.openchamber.visual.field.attachmentSaveMode.${mode}`)}
                description={mode === "all" ? t("settings.openchamber.visual.field.saveAllAttachmentsAsFilesInfo") : undefined}
              />
            ))}
          </SettingsRadioGroup>
        </SettingsControlGroup>
        <View class={SETTINGS_OPTION_STACK_CLASS}>
          <SettingsCheckboxRow
            checked={allowPromptingSubagentSessions()}
            onChange={(enabled: boolean) => store().setAllowPromptingSubagentSessions(enabled)}
            label={t("settings.openchamber.visual.field.allowPromptingSubagentSessions")}
            ariaLabel={t("settings.openchamber.visual.field.allowPromptingSubagentSessionsAria")}
            settingsItem="chat.subagent-read-only-banner"
          />
          <SettingsCheckboxRow
            checked={snippetPickerEnabled()}
            onChange={(enabled: boolean) => store().setSnippetPickerEnabled(enabled)}
            label={t("settings.openchamber.visual.field.snippetPickerEnabled")}
            ariaLabel={t("settings.openchamber.visual.field.snippetPickerEnabled")}
            info={t("settings.openchamber.visual.field.snippetPickerEnabledInfo")}
            settingsItem="chat.snippet-picker"
          />
        </View>
      </SettingsSection>

      <SettingsSection title={t("settings.layout.chat.section.agentSwitching")}>
        <SettingsCheckboxRow
          checked={keepModelOnAgentSwitch()}
          onChange={(enabled: boolean) => store().setKeepModelOnAgentSwitch(enabled)}
          label={t("settings.openchamber.visual.field.keepModelOnAgentSwitch")}
          ariaLabel={t("settings.openchamber.visual.field.keepModelOnAgentSwitch")}
          info={t("settings.openchamber.visual.field.keepModelOnAgentSwitchInfo")}
          settingsItem="chat.keep-model-on-agent-switch"
        />
      </SettingsSection>

      <SettingsSection title={t("settings.layout.chat.section.draftsAndHistory")} contentClass="gap-3">
        <View class={SETTINGS_OPTION_STACK_CLASS}>
          {isMobile() ? null : (
            <SettingsCheckboxRow
              checked={inputSpellcheckEnabled()}
              onChange={(enabled: boolean) => {
                store().setInputSpellcheckEnabled(enabled);
                void updateDesktopSettings({ inputSpellcheckEnabled: enabled });
              }}
              label={t("settings.openchamber.visual.field.enableSpellcheckInTextInputs")}
              ariaLabel={t("settings.openchamber.visual.field.enableSpellcheckInTextInputsAria")}
              settingsItem="chat.spellcheck"
            />
          )}
        </View>
        <View>
          <SettingsFieldRow
            label={t("settings.openchamber.visual.field.inputHistoryScope")}
            info={t("settings.openchamber.visual.field.inputHistoryScopeDescription")}
            settingsItem="chat.input-history-scope"
          >
            <SettingsChipGroup
              value={props.inputHistory?.scope ?? "global"}
              options={chipOptions(INPUT_HISTORY_SCOPE_OPTIONS)}
              onChange={(scope: InputHistoryScope) => {
                props.inputHistory?.applyScope(scope);
                void updateDesktopSettings({ inputHistoryScope: scope });
              }}
              accessibilityLabel={t("settings.openchamber.visual.section.inputHistoryScopeAria")}
            />
          </SettingsFieldRow>
          <SettingsFieldRow
            label={t("settings.openchamber.visual.field.inputHistoryLimit")}
            description={t("settings.openchamber.visual.field.inputHistoryLimitDescription")}
            settingsItem="chat.input-history-limit"
          >
            <View class={SETTINGS_NUMBER_STEPPER_ROW_CLASS}>
              <NumberInput
                testID="chat-settings-input-history-limit"
                value={props.inputHistory?.entryLimit ?? null}
                onValueChange={handleInputHistoryLimitChange}
                min={MIN_INPUT_HISTORY_LIMIT}
                max={MAX_INPUT_HISTORY_LIMIT}
                step={1}
                inputClass={SETTINGS_NUMBER_INPUT_CLASS}
                deferExternalValueWhileFocused
                label={t("settings.openchamber.visual.field.inputHistoryLimitAria")}
              />
              <Text class={SETTINGS_NUMBER_UNIT_CLASS}>{t("settings.openchamber.visual.field.inputHistoryLimitUnit")}</Text>
            </View>
          </SettingsFieldRow>
        </View>
      </SettingsSection>
    </>
  );
}

function AssistanceTab(outer: { settings: ChatSettingsProps }) {
  const props = outer.settings;
  const draftStartersVisible = ui((state) => state.draftStartersVisible);
  const sessionRecapEnabled = ui((state) => state.sessionRecapEnabled);
  const sessionSuggestionEnabled = ui((state) => state.sessionSuggestionEnabled);
  const sessionReviewOfferEnabled = ui((state) => state.sessionReviewOfferEnabled);
  const sessionGoalEnabled = ui((state) => state.sessionGoalEnabled);
  const sessionGoalDefaultBudgetEnabled = ui((state) => state.sessionGoalDefaultBudgetEnabled);
  const sessionGoalDefaultBudget = ui((state) => state.sessionGoalDefaultBudget);
  const jevAvailable = () => props.jevAvailable === true;
  const enterpriseMode = useHook(() => useEnterpriseMode());

  return (
    <>
      <SettingsSection
        title={t("settings.openchamber.visual.section.sessionAssistance")}
        settingsItem="chat.session-assistance"
        contentClass={SETTINGS_OPTION_STACK_CLASS}
      >
        <SettingsCheckboxRow
          checked={draftStartersVisible()}
          onChange={(enabled: boolean) => {
            store().setDraftStartersVisible(enabled);
            void updateDesktopSettings({ draftStartersVisible: enabled });
          }}
          label={t("settings.openchamber.visual.field.draftStartersVisible")}
          ariaLabel={t("settings.openchamber.visual.field.draftStartersVisibleAria")}
          settingsItem="chat.draft-starters-visible"
        />
        <SettingsCheckboxRow
          checked={sessionRecapEnabled()}
          onChange={(enabled: boolean) => store().setSessionRecapEnabled(enabled)}
          label={t("settings.openchamber.visual.field.sessionRecap")}
          ariaLabel={t("settings.openchamber.visual.field.sessionRecapAria")}
          settingsItem="chat.session-recap"
        />
        <SettingsCheckboxRow
          checked={sessionSuggestionEnabled()}
          onChange={(enabled: boolean) => store().setSessionSuggestionEnabled(enabled)}
          label={t("settings.openchamber.visual.field.sessionSuggestion")}
          ariaLabel={t("settings.openchamber.visual.field.sessionSuggestionAria")}
          settingsItem="chat.session-suggestion"
        />
        <SettingsCheckboxRow
          checked={jevAvailable() && sessionReviewOfferEnabled()}
          onChange={(enabled: boolean) => store().setSessionReviewOfferEnabled(enabled)}
          disabled={!jevAvailable()}
          label={t("settings.openchamber.visual.field.sessionReviewOffer")}
          ariaLabel={t("settings.openchamber.visual.field.sessionReviewOffer")}
          info={t("settings.openchamber.visual.field.sessionReviewOfferInfo")}
          footer={<JevAccessNote />}
          settingsItem="chat.session-review-offer"
        />
      </SettingsSection>

      <SettingsSection
        title={t("settings.openchamber.visual.goal.sectionTitle")}
        info={t("settings.openchamber.visual.goal.description")}
        contentClass="gap-3"
      >
        <SettingsCheckboxRow
          checked={sessionGoalEnabled()}
          onChange={(enabled: boolean) => store().setSessionGoalEnabled(enabled)}
          label={t("settings.openchamber.visual.field.sessionGoal")}
          ariaLabel={t("settings.openchamber.visual.field.sessionGoalAria")}
          settingsItem="chat.session-goal"
        />
        <View>
          <SessionGoalCheckerField
            testID="session-goal-checker"
            disabled={!sessionGoalEnabled()}
            jevAvailable={jevAvailable()}
            canSetUpJev={!enterpriseMode()}
            openClassificationProviders={openClassificationProviders}
          />
          <SessionGoalMaxTurnsField disabled={!sessionGoalEnabled()} />
          <SessionGoalAuditTimeoutField testID="session-goal-audit-timeout" disabled={!sessionGoalEnabled()} />
          <SettingsFieldRow
            label={(
              <SettingsCheckboxRow
                checked={sessionGoalDefaultBudgetEnabled()}
                onChange={(enabled: boolean) => store().setSessionGoalDefaultBudgetEnabled(enabled)}
                disabled={!sessionGoalEnabled()}
                label={t("settings.openchamber.visual.goal.budgetLabel")}
                ariaLabel={t("settings.openchamber.visual.goal.budgetAria")}
              />
            )}
            settingsItem="chat.session-goal-budget"
          >
            <NumberInput
              testID="chat-settings-goal-budget"
              value={sessionGoalDefaultBudget()}
              onValueChange={(value) => {
                if (Number.isFinite(value) && value > 0) store().setSessionGoalDefaultBudget(Math.floor(value));
              }}
              min={1000}
              max={100000000}
              step={50000}
              disabled={!sessionGoalEnabled() || !sessionGoalDefaultBudgetEnabled()}
              inputClass={SETTINGS_NUMBER_INPUT_CLASS}
              label={t("settings.openchamber.visual.goal.budgetAria")}
            />
          </SettingsFieldRow>
        </View>
      </SettingsSection>
    </>
  );
}

export function ChatSettings(props: ChatSettingsProps) {
  const ownTab = signal<ChatSettingsTab>("messages");
  const tab = () => props.tab ?? ownTab();
  const setTab = (next: ChatSettingsTab) => {
    ownTab.set(next);
    props.onTabChange?.(next);
  };
  const tabs = () => TABS.map((id) => ({
    id,
    label: t(TAB_LABEL[id]),
    accessory: <SettingsNewBadge items={props.chatSettingsTabAnchors?.(id) ?? []} />,
  }));

  return (
    <View testID={props.testID} class="flex-col">
      <View class="mb-8">
        <SortableTabsStrip
          testID={props.testID ? `${props.testID}-tabs` : undefined}
          items={tabs()}
          activeId={tab()}
          label={t("sortableTabsStrip.aria.tabs")}
          closeLabel={(label) => label}
          onSelect={(id) => {
            const next = TABS.find((entry) => entry === id);
            if (next) setTab(next);
          }}
          layoutMode="fit"
          variant="active-pill"
          pillSize="form"
          class="h-8 max-w-[448px]"
        />
      </View>
      <View class="flex-col">
        {tab() === "messages" ? <MessagesTab /> : null}
        {tab() === "composer" ? <ComposerTab settings={props} /> : null}
        {tab() === "assistance" ? <AssistanceTab settings={props} /> : null}
      </View>
    </View>
  );
}
