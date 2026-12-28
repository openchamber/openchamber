import { computed, platform, Text, View } from "nsh";

import type { useSessionAutoCleanup } from "@/hooks/useSessionAutoCleanup";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { snapshot, track } from "../state/bind";
import { Button } from "./button";
import { Icon } from "./icon";
import { NumberInput } from "./number-input/number-input";
import { rowTooltip } from "./row-tooltip";
import {
  SettingsCheckboxRow,
  SettingsChipGroup,
  SettingsFieldRow,
  SettingsSection,
  SETTINGS_ICON_BUTTON_CLASS,
  SETTINGS_NUMBER_INPUT_CLASS,
  SETTINGS_NUMBER_STEPPER_ROW_CLASS,
  SETTINGS_NUMBER_UNIT_CLASS,
  SETTINGS_OPTION_STACK_CLASS,
} from "./settings-section";
import { toast } from "./toast";

type Cleanup = ReturnType<typeof useSessionAutoCleanup>;
type Action = Cleanup["action"];
type Target = "unarchived" | "archived";
type RetentionPreferences = Pick<ReturnType<typeof useUIStore.getState>,
  | "showDeletionDialog" | "setShowDeletionDialog"
  | "autoDeleteEnabled" | "setAutoDeleteEnabled" | "setAutoDeleteLastRunAt"
  | "autoDeleteAfterDays" | "setAutoDeleteAfterDays"
  | "sessionRetentionOnlyArchived" | "setSessionRetentionOnlyArchived"
  | "sessionRetentionAction" | "setSessionRetentionAction"
  | "sessionWorkEnabled" | "sessionRetentionIncludeInWork" | "setSessionRetentionIncludeInWork"
>;

export type SessionRetentionSettingsProps = {
  cleanup?: Pick<Cleanup, "candidates" | "isRunning" | "runCleanup" | "action" | "status">;
  resetRetentionClock?: () => void;
  settings?: RetentionPreferences;
  isMobile?: boolean;
  testID?: string;
};

const DEFAULT_RETENTION_DAYS = 30;

export function SessionRetentionSettings(props: SessionRetentionSettingsProps) {
  const settings = () => props.settings ?? snapshot(useUIStore);
  const shown = <Name extends keyof RetentionPreferences>(name: Name) => computed(() => (props.settings ?? track(useUIStore))[name]);
  const onlyArchived = shown("sessionRetentionOnlyArchived");
  const chosenAction = shown("sessionRetentionAction");
  const showDeletionDialog = shown("showDeletionDialog");
  const autoDeleteEnabled = shown("autoDeleteEnabled");
  const autoDeleteAfterDays = shown("autoDeleteAfterDays");
  const sessionWorkEnabled = shown("sessionWorkEnabled");
  const includeInWork = shown("sessionRetentionIncludeInWork");
  const action = () => props.cleanup?.action ?? (onlyArchived() ? "delete" : chosenAction());
  const isRunning = () => props.cleanup?.isRunning ?? false;
  const id = (part: string) => props.testID && `${props.testID}-${part}`;

  const changeAutoCleanup = (enabled: boolean) => {
    const state = settings();
    if (enabled) {
      props.resetRetentionClock?.();
      state.setAutoDeleteLastRunAt(null);
    }
    state.setAutoDeleteEnabled(enabled);
  };

  const runCleanup = async () => {
    const cleanup = props.cleanup;
    if (!cleanup || cleanup.isRunning) return;
    const result = await cleanup.runCleanup({ force: true }).catch(() => {
      toast.error(t("sessions.sidebar.group.empty.loadFailed"));
      return null;
    });
    if (!result || (result.skippedReason && result.skippedReason !== "no-candidates")) return;

    const archived = result.action === "archive";
    const completed = result.completedIds.length;
    const failed = result.failedIds.length;
    if (completed === 0 && failed === 0) {
      toast.message(t(archived
        ? "settings.openchamber.sessionRetention.toast.noneEligibleArchive"
        : "settings.openchamber.sessionRetention.toast.noneEligibleDelete"));
    }
    if (completed > 0) {
      toast.success(t(archived
        ? "settings.openchamber.sessionRetention.toast.archivedCount"
        : "settings.openchamber.sessionRetention.toast.deletedCount", { count: completed }));
    }
    if (failed > 0) {
      toast.error(t(archived
        ? "settings.openchamber.sessionRetention.toast.failedArchiveCount"
        : "settings.openchamber.sessionRetention.toast.failedDeleteCount", { count: failed }));
    }
  };

  const eligibleText = () => {
    const cleanup = props.cleanup;
    if (cleanup?.status === "error") return t("sessions.sidebar.group.empty.loadFailed");
    if (cleanup?.status !== "ready") return t("sessions.sidebar.group.empty.loadingSessions");
    return t(action() === "archive"
      ? "settings.openchamber.sessionRetention.manualCleanup.eligibleArchiveNow"
      : "settings.openchamber.sessionRetention.manualCleanup.eligibleDeleteNow", { count: cleanup.candidates.length });
  };

  const retentionTargetLabel = () => t("settings.layout.sessions.retention.target");
  const includeInWorkLabel = () => t("settings.openchamber.sessionRetention.field.includeInWork");
  const isMobile = () => props.isMobile ?? (platform.idiom === "phone" || platform.idiom === "pad");

  return (
    <SettingsSection
      testID={props.testID}
      title={t("settings.openchamber.sessionRetention.title")}
      info={t(onlyArchived()
        ? "settings.openchamber.sessionRetention.archivedTooltip"
        : "settings.openchamber.sessionRetention.tooltip")}
      infoTestID={id("section-info")}
      contentClass="space-y-2"
    >
      <View class={SETTINGS_OPTION_STACK_CLASS}>
        <SettingsCheckboxRow
          testID={id("deletion-dialog")}
          settingsItem="sessions.deletion-dialog"
          checked={showDeletionDialog()}
          onChange={(value: boolean) => settings().setShowDeletionDialog(value)}
          label={t("settings.openchamber.defaults.field.showDeletionDialog")}
          ariaLabel={t("settings.openchamber.defaults.field.showDeletionDialogAria")}
        />
        <SettingsCheckboxRow
          testID={id("auto-cleanup")}
          settingsItem="sessions.auto-cleanup"
          checked={autoDeleteEnabled()}
          onChange={changeAutoCleanup}
          label={t("settings.openchamber.sessionRetention.field.enableAutoCleanup")}
          ariaLabel={t("settings.openchamber.sessionRetention.field.enableAutoCleanupAria")}
        />
        {sessionWorkEnabled() ? (
          <SettingsCheckboxRow
            testID={id("include-in-work")}
            infoTestID={id("include-in-work-info")}
            settingsItem="sessions.retention-include-in-work"
            checked={includeInWork()}
            disabled={onlyArchived()}
            onChange={(value: boolean) => settings().setSessionRetentionIncludeInWork(value)}
            label={includeInWorkLabel()}
            ariaLabel={includeInWorkLabel()}
            info={t("settings.openchamber.sessionRetention.field.includeInWorkInfo")}
          />
        ) : null}
      </View>

      <View>
        <SettingsFieldRow
          testID={id("target")}
          infoTestID={id("target-info")}
          settingsItem="sessions.retention-only-archived"
          label={retentionTargetLabel()}
          info={t(onlyArchived()
            ? "settings.openchamber.sessionRetention.field.archivedDescription"
            : action() === "archive"
              ? "settings.openchamber.sessionRetention.field.unarchivedArchiveDescription"
              : "settings.openchamber.sessionRetention.field.unarchivedDeleteDescription")}
        >
          <SettingsChipGroup<Target>
            testID={id("targets")}
            value={onlyArchived() ? "archived" : "unarchived"}
            onChange={(value: Target) => settings().setSessionRetentionOnlyArchived(value === "archived")}
            accessibilityLabel={retentionTargetLabel()}
            options={[
              { value: "unarchived", testID: id("unarchived"), label: t("settings.layout.sessions.retention.target.unarchived"), disabled: isRunning() },
              { value: "archived", testID: id("archived"), label: t("settings.layout.sessions.retention.target.archived"), disabled: isRunning() },
            ]}
          />
        </SettingsFieldRow>

        <SettingsFieldRow
          testID={id("period")}
          settingsItem="sessions.retention-period"
          label={t("settings.openchamber.sessionRetention.field.retentionPeriod")}
        >
          <View class={SETTINGS_NUMBER_STEPPER_ROW_CLASS}>
            <NumberInput
              testID={id("days")}
              class={isMobile() ? "w-[13.375rem]" : "w-[11.875rem]"}
              value={autoDeleteAfterDays()}
              onValueChange={(value) => settings().setAutoDeleteAfterDays(value)}
              min={1}
              max={365}
              step={1}
              mobile={isMobile()}
              label={t("settings.openchamber.sessionRetention.field.retentionPeriodAria")}
              decreaseLabel={t("numberInput.actions.decreaseAria")}
              increaseLabel={t("numberInput.actions.increaseAria")}
              inputClass={`${SETTINGS_NUMBER_INPUT_CLASS} tabular-nums`}
            />
            <Text testID={id("days-unit")} class={SETTINGS_NUMBER_UNIT_CLASS}>
              {t("settings.openchamber.sessionRetention.field.days")}
            </Text>
            <View class="shrink-0" tooltip={rowTooltip(t("settings.common.actions.reset"))}>
              <Button
                testID={id("reset")}
                size="sm"
                variant="ghost"
                onPress={() => settings().setAutoDeleteAfterDays(DEFAULT_RETENTION_DAYS)}
                disabled={autoDeleteAfterDays() === DEFAULT_RETENTION_DAYS}
                class={SETTINGS_ICON_BUTTON_CLASS}
                accessibilityLabel={t("settings.openchamber.sessionRetention.actions.resetRetentionAria")}
              >
                <Icon name="restart" class="size-4" />
              </Button>
            </View>
          </View>
        </SettingsFieldRow>

        <SettingsFieldRow
          testID={id("action")}
          settingsItem="sessions.retention-action"
          label={t("settings.openchamber.sessionRetention.field.whenSessionsExpire")}
        >
          <SettingsChipGroup<Action>
            testID={id("actions")}
            value={action()}
            onChange={(value: Action) => settings().setSessionRetentionAction(value)}
            options={[
              { value: "archive", testID: id("archive"), label: t("settings.openchamber.sessionRetention.action.archive"), disabled: onlyArchived() },
              { value: "delete", testID: id("delete"), label: t("settings.openchamber.sessionRetention.action.delete") },
            ]}
          />
        </SettingsFieldRow>

        <SettingsFieldRow testID={id("manual")} label={t("settings.openchamber.sessionRetention.manualCleanup.title")}>
          <Button
            testID={id("cleanup")}
            variant="outline"
            size="sm"
            onPress={() => void runCleanup()}
            disabled={isRunning()}
            class="font-normal"
            label={t(isRunning()
              ? "settings.openchamber.sessionRetention.actions.cleaningUp"
              : "settings.openchamber.sessionRetention.actions.runCleanupNow")}
          />
          <Text
            testID={id("eligible")}
            class="min-w-0 shrink truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground"
            accessibilityLiveRegion="polite"
            tooltip={rowTooltip(eligibleText())}
          >
            {eligibleText()}
          </Text>
        </SettingsFieldRow>
      </View>
    </SettingsSection>
  );
}
