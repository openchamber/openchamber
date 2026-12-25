import { Text, View } from "nsh";
import type { ProjectSetupState } from "@/components/sections/projects/useProjectSetup";
import type { ProjectSetupSource } from "@/lib/openchamberConfig";

import { Button } from "./button";
import { SettingsCardChip, SettingsCardPill } from "./settings-cards";
import { SETTINGS_HELPER_CLASS } from "./settings-section";
import { t } from "../lib/i18n";

export type ProjectScopeChipProps = {
  source: ProjectSetupSource;
  testID?: string;
};

export type ProjectSetupUnavailableProps = {
  setupState: Pick<ProjectSetupState, "load" | "reload">;
  testID?: string;
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export function ProjectScopeChip(props: ProjectScopeChipProps) {
  return () =>
    props.source === "shared" ? (
      <SettingsCardPill testID={props.testID} tone="info">
        {t("settings.projects.scope.team")}
      </SettingsCardPill>
    ) : (
      <SettingsCardChip testID={props.testID} class="leading-[15px]">{t("settings.projects.scope.personal")}</SettingsCardChip>
    );
}

export function ProjectSetupUnavailable(props: ProjectSetupUnavailableProps) {
  return () => {
    if (props.setupState.load.state === "failed") {
      return (
        <View testID={props.testID} class="flex-row flex-wrap items-center gap-3">
          <Text testID={part(props.testID, "message")} class="min-w-0 shrink text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">
            {t("settings.projects.setup.loadFailed")}
          </Text>
          <Button
            testID={part(props.testID, "retry")}
            size="xs"
            variant="outline"
            onPress={() => void props.setupState.reload()}
            label={t("settings.projects.setup.retry")}
          />
        </View>
      );
    }
    return (
      <Text testID={props.testID} class={SETTINGS_HELPER_CLASS}>
        {t("settings.projects.actions.state.loading")}
      </Text>
    );
  };
}
