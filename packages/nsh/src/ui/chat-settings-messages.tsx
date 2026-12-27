import { View } from "nsh";

import { canCopyImageToClipboard } from "@/components/chat/message/imageExportTarget";
import { deleteMessageSearchIndex, readMessageSearchStatus } from "@/lib/messageSearch";
import { updateDesktopSettings } from "@/lib/persistence";
import type { ChatWidth, ImageExportTarget } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import {
  CHAT_WIDTH_OPTIONS,
  chipOptions,
  DIFF_LAYOUT_OPTIONS,
  IMAGE_EXPORT_TARGET_OPTIONS,
  MERMAID_RENDERING_OPTIONS,
  NESTED_OPTION_CLASS,
  store,
  ui,
  USER_MESSAGE_RENDERING_OPTIONS,
} from "./chat-settings-model";
import { MessageSearchSettings } from "./message-search-settings";
import { SETTINGS_OPTION_STACK_CLASS, SettingsAnchorView, SettingsCheckboxRow, SettingsChipGroup, SettingsFieldRow, SettingsSection } from "./settings-section";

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

export function MessagesTab() {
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
        <SettingsAnchorView settingsItem="chat.reasoning" class={SETTINGS_OPTION_STACK_CLASS}>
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
        </SettingsAnchorView>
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
