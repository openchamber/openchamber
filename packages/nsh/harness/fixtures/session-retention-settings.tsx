import { host, platform, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { SessionRetentionSettings } from "../../src/ui/session-retention-settings";
import {
  retentionColumns,
  retentionFixtureResult,
  type RetentionState,
} from "../../src/ui/session-retention-settings.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function RetentionFrame({ state }: { state: RetentionState }) {
  const { id, width, direction } = state;
  const preferences = signal({
    showDeletionDialog: state.deletionDialog,
    autoDeleteEnabled: state.autoCleanup,
    autoDeleteAfterDays: state.days,
    sessionRetentionOnlyArchived: state.onlyArchived,
    sessionRetentionAction: state.action,
    sessionWorkEnabled: state.workEnabled,
    sessionRetentionIncludeInWork: state.includeInWork,
  });
  const record = (part: string, value: boolean | number | string | null) => probe(`${id}:${part}:${value}`)();
  const set = <K extends keyof ReturnType<typeof preferences>>(key: K, value: ReturnType<typeof preferences>[K]) => {
    record(key, value);
    preferences.update((old) => ({ ...old, [key]: value }));
  };
  const candidates = Array.from({ length: state.eligible }, (_, index) => `retention-fixture-${index}`);

  return (
    <View testID={`${id}-frame`} class="@container" style={{ width, direction }}>
      <SessionRetentionSettings
        testID={id}
        isMobile={state.mobile}
        settings={{
          ...preferences(),
          setShowDeletionDialog: (value) => set("showDeletionDialog", value),
          setAutoDeleteEnabled: (value) => set("autoDeleteEnabled", value),
          setAutoDeleteLastRunAt: (value) => record("autoDeleteLastRunAt", value),
          setAutoDeleteAfterDays: (value) => set("autoDeleteAfterDays", value),
          setSessionRetentionAction: (value) => set("sessionRetentionAction", value),
          setSessionRetentionOnlyArchived: (value) => {
            record("sessionRetentionOnlyArchived", value);
            preferences.update((old) => ({
              ...old,
              sessionRetentionOnlyArchived: value,
              sessionRetentionAction: value ? "delete" : old.sessionRetentionAction,
            }));
          },
          setSessionRetentionIncludeInWork: (value) => set("sessionRetentionIncludeInWork", value),
        }}
        resetRetentionClock={() => record("resetRetentionClock", true)}
        cleanup={{
          status: state.status,
          isRunning: state.running,
          candidates,
          action: preferences().sessionRetentionAction,
          runCleanup: (options) => {
            record("runCleanup", options?.force ?? false);
            return retentionFixtureResult(state.outcome, preferences().sessionRetentionAction);
          },
        }}
      />
    </View>
  );
}

export function SessionRetentionSettingsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const language = host.params.locale === "en" ? "en" : "ar";
  if (language === "ar") void showLocale(language);
  const selected = host.params.case;
  const columns = selected
    ? retentionColumns.map((column) => column.filter(({ id }) => id === selected)).filter((column) => column.length)
    : retentionColumns;

  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {locale() === language ? columns.map((column) => (
        <View class="items-start gap-3">
          {column.map((state) => <RetentionFrame state={state} />)}
        </View>
      )) : null}
      <Toaster
        closeLabel={t("dialog.common.actions.close")}
        rtl={language === "ar"}
        testIDs={{
          "toast-1": "session-retention-settings-toast-1",
          "toast-2": "session-retention-settings-toast-2",
        }}
      />
    </View>
  );
}
