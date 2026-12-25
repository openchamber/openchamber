import { cleanup, computed, signal, Text, View } from "nsh";

import { reportSettingsSaveState } from "@/lib/persistence";
import { getRuntimeKey } from "@/lib/runtime-switch";

import { heldAnswer } from "../host/held-answer";
import type { HeldAnswer } from "../host/held-answer";
import { t } from "../lib/i18n";
import { Button } from "./button";
import { EnvironmentVariablesEditor } from "./environment-variables-editor";
import { SavedSecretsList } from "./saved-secrets-list";
import { SETTINGS_HELPER_CLASS, SettingsSection } from "./settings-section";
import { toast } from "./toast";

export type UserEnvironment = { names: string[]; secrets: string[] };
export type UserEnvironmentUpdate = { variables?: Record<string, string | null>; secrets?: Record<string, null> };

type LoadState =
  | { state: "loading" }
  | { state: "ready"; names: string[]; secrets: string[] }
  | { state: "failed" };

export type EnvironmentVariablesSettingsProps = {
  enterpriseMode?: boolean;
  connectedToSharedService?: boolean;
  fetchEnvironment?: () => Promise<UserEnvironment>;
  held?: HeldAnswer<UserEnvironment>;
  updateEnvironment?: (update: UserEnvironmentUpdate) => Promise<UserEnvironment>;
  restartOpenCode?: () => Promise<boolean>;
  testID?: string;
};

export function EnvironmentVariablesSettings(props: EnvironmentVariablesSettingsProps) {
  const load = signal<LoadState>({ state: "loading" });
  const changed = signal(false);
  const restarting = signal(false);
  const held = props.held ?? heldAnswer<UserEnvironment>();
  const show = ({ names, secrets }: UserEnvironment) => load.set({ state: "ready", names, secrets });
  if (props.fetchEnvironment) cleanup(held.follow(props.fetchEnvironment, show, () => load.set({ state: "failed" })));

  const save = async (update: UserEnvironmentUpdate): Promise<boolean> => {
    reportSettingsSaveState("saving");
    try {
      if (!props.updateEnvironment) throw new Error(t("settings.environment.editor.saveFailed"));
      const runtime = getRuntimeKey();
      const environment = await props.updateEnvironment(update);
      held.keep(environment, runtime);
      show(environment);
      if (update.variables) changed.set(true);
      reportSettingsSaveState("saved");
      return true;
    } catch {
      reportSettingsSaveState("error");
      toast.error(t("settings.environment.editor.saveFailed"));
      return false;
    }
  };

  const restart = async () => {
    restarting.set(true);
    try {
      if (await (props.restartOpenCode?.() ?? Promise.resolve(false))) changed.set(false);
    } finally {
      restarting.set(false);
    }
  };

  const failed = computed(() => load().state === "failed");
  const ready = () => {
    const current = load();
    return current.state === "ready" ? current : null;
  };
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  return (
    <SettingsSection
      title={t("settings.environment.user.title")}
      info={t("settings.environment.user.info")}
      settingsItem="general.environment-variables"
    >
      <View testID={props.testID} class="gap-3">
        {props.enterpriseMode ? <Text class={SETTINGS_HELPER_CLASS}>{t("settings.environment.user.enterpriseNote")}</Text> : null}
        {failed() ? (
          <Text testID={part("failed")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">{t("settings.environment.editor.loadFailed")}</Text>
        ) : (
          <>
            <EnvironmentVariablesEditor
              testID={part("editor")}
              names={ready()?.names ?? []}
              disabled={!ready()}
              onSet={(name: string, value: string) => save({ variables: { [name]: value } })}
              onRemove={(name: string) => save({ variables: { [name]: null } })}
            />
            <SavedSecretsList
              names={ready()?.secrets ?? []}
              disabled={!ready()}
              onRemove={(name: string) => void save({ secrets: { [name]: null } })}
            />
          </>
        )}
        {changed() && !props.enterpriseMode ? (
          <View testID={part("restart-row")} class="flex-row flex-wrap items-center gap-2">
            <Text class={SETTINGS_HELPER_CLASS}>
              {t(props.connectedToSharedService ? "settings.environment.user.sharedServiceNote" : "settings.environment.user.restartNote")}
            </Text>
            <Button
              testID={part("restart")}
              variant="outline"
              size="xs"
              disabled={restarting()}
              onPress={() => void restart()}
              class="shrink-0 font-normal"
              label={restarting() ? t("settings.openchamber.opencodeCli.actions.restartingOpenCode") : t("settings.openchamber.opencodeCli.actions.restart")}
            />
          </View>
        ) : null}
      </View>
    </SettingsSection>
  );
}
