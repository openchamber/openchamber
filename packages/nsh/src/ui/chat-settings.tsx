import { signal, Text, View } from "nsh";

import { openClassificationProviders } from "@/components/sections/classification/classifierSources";
import type { ChatSettingsTab } from "@/components/sections/openchamber/chatSettingsTabs";
import { MAX_INPUT_HISTORY_LIMIT, MIN_INPUT_HISTORY_LIMIT, isInputHistoryLimit } from "@/lib/inputHistoryScope";
import type { InputHistoryScope } from "@/lib/inputHistoryScope";
import { updateDesktopSettings } from "@/lib/persistence";
import type { FollowUpBehavior } from "@/stores/messageQueueStore";
import { useEnterpriseMode } from "@/stores/useEnterprisePolicyStore";
import type { DocumentAttachBehavior, LargeTextPasteBehavior } from "@/stores/useUIStore";

import { t, translate } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { useHook } from "../state/hooks/use-hook";
import { JevAccessNote } from "./jev-access-note";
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
import type { ChipOption } from "./chat-settings-model";
import { chipOptions, ui, store } from "./chat-settings-model";
import { MessagesTab } from "./chat-settings-messages";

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

const TABS = ["messages", "composer", "assistance"] as const;

const TAB_LABEL = {
  messages: "settings.layout.chat.tab.messages",
  composer: "settings.layout.chat.tab.composer",
  assistance: "settings.layout.chat.tab.assistance",
} as const satisfies Record<ChatSettingsTab, I18nKey>;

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
