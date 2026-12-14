import { signal, Text, View } from "nsh";

import type { AccountStorageBackend } from "@/lib/account/storage";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { SETTINGS_HELPER_CLASS, SettingsCheckboxRow, SettingsSection } from "./settings-section";
import { toast } from "./toast";

type ExportBackend = Pick<AccountStorageBackend, "exportArchive">;
type Archive = Awaited<ReturnType<ExportBackend["exportArchive"]>>;

export type AccountExportSectionProps = {
  backend?: ExportBackend;
  secretsAllowed: boolean;
  saveArchive?: (archive: Archive) => void | Promise<void>;
  storageRequestErrorCode?: (error: Error) => string | undefined;
  testID?: string;
};

export function AccountExportSection(props: AccountExportSectionProps) {
  const includeSecrets = signal(false);
  const busy = signal(false);
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;

  const runExport = async () => {
    if (busy()) return;
    const { backend, saveArchive, storageRequestErrorCode, secretsAllowed } = props;
    const done = t("settings.account.export.done");
    const failed = t("settings.account.export.failed");
    const syncOff = t("settings.account.export.syncOff");
    if (!backend || !saveArchive) {
      toast.error(failed);
      return;
    }

    busy.set(true);
    try {
      const archive = await backend.exportArchive(includeSecrets() && secretsAllowed);
      await saveArchive(archive);
      toast.success(done);
    } catch (error) {
      const code = error instanceof Error ? storageRequestErrorCode?.(error) : undefined;
      toast.error(code === "sync_off" ? syncOff : failed);
    } finally {
      busy.set(false);
    }
  };

  return (
    <SettingsSection title={t("settings.account.export.title")} settingsItem="account.export">
      <View class="gap-3">
        <Text testID={part("description")} class={SETTINGS_HELPER_CLASS}>{t("settings.account.export.description")}</Text>
        {props.secretsAllowed ? (
          <SettingsCheckboxRow
            checked={includeSecrets()}
            onChange={(checked: boolean) => includeSecrets.set(checked)}
            label={t("settings.account.export.includeSecrets")}
            description={t("settings.account.export.includeSecretsHint")}
            testID={part("secrets-row")}
            controlTestID={part("secrets-box")}
          />
        ) : null}
        <Button
          testID={part("action")}
          size="sm"
          variant="outline"
          class="self-start focus-visible:bg-btn-outline-bg-hover"
          disabled={busy()}
          onPress={() => void runExport()}
          label={t("settings.account.export.action")}
        />
      </View>
    </SettingsSection>
  );
}
