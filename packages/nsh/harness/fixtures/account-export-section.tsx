import { host, platform, View } from "nsh";

import { direction, locale, showLocale, t } from "../../src/lib/i18n";
import { AccountExportSection } from "../../src/ui/account-export-section";
import {
  accountExportFixtureContents,
  accountExportFixtureFilename,
  accountExportFixtureLocale,
  accountExportSectionStates,
} from "../../src/ui/account-export-section.states";
import type { AccountExportSectionState } from "../../src/ui/account-export-section.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function ExportFrame(state: AccountExportSectionState) {
  const syncOff = new Error("sync_off");
  const saveArchive = async ({ blob, filename }: { blob: Blob; filename: string }) => {
    probe(`${state.id}:save:${filename}:${await blob.text()}`)();
    if (host.params.save === "fail") throw new Error("Save failed");
  };
  return (
    <View testID={state.id} style={{ width: state.width, direction: state.direction }}>
      <AccountExportSection
        testID={state.id}
        secretsAllowed={state.secretsAllowed}
        backend={{
          exportArchive: async (includeSecrets) => {
            probe(`${state.id}:export:${includeSecrets}`)();
            if (state.outcome === "pending") return new Promise(() => {});
            if (state.outcome === "sync_off") throw syncOff;
            if (state.outcome === "failed") throw new Error("Export failed");
            return { filename: accountExportFixtureFilename, blob: new Blob([accountExportFixtureContents]) };
          },
        }}
        saveArchive={host.params.save === "absent" ? undefined : saveArchive}
        storageRequestErrorCode={(error) => error === syncOff ? "sync_off" : undefined}
      />
    </View>
  );
}

export function AccountExportSectionFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(accountExportFixtureLocale);
  return (
    <View testID="fixture" class="w-full flex-1 items-start gap-4 bg-background p-4 text-foreground">
      {locale() === accountExportFixtureLocale ? accountExportSectionStates.map((row) => (
        <View class="flex-row items-start gap-4">
          {row.map((state) => <ExportFrame {...state} />)}
        </View>
      )) : null}
      <Toaster rtl={direction() === "rtl"} closeLabel={t("dialog.common.actions.close")} />
    </View>
  );
}
