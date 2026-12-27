import { Text, View, computed, effect, signal, untracked } from "nsh";

import type { EnvironmentCommandStatus, EnvironmentUpdate, ProjectEnvironment } from "@/lib/environmentApi";
import type * as EnvironmentApi from "@/lib/environmentApi";
import { reportSettingsSaveState } from "@/lib/persistence";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { EnvironmentVariablesEditor } from "./environment-variables-editor";
import { Input } from "./input/input";
import { SavedSecretsList } from "./saved-secrets-list";
import { SettingsInfoHint } from "./settings-info-hint";
import { SETTINGS_FIELD_LABEL_CLASS, SETTINGS_HELPER_CLASS, SettingsCheckboxRow, SettingsSection } from "./settings-section";
import { toast } from "./toast";

type LoadState =
  | { state: "loading" }
  | { state: "ready"; environment: ProjectEnvironment }
  | { state: "failed" };

export type ProjectEnvironmentApi = Pick<typeof EnvironmentApi, "fetchProjectEnvironment" | "reloadProjectEnvironment" | "updateProjectEnvironment">;

export type ProjectEnvironmentSectionProps = {
  projectRef: { id: string; path: string };
  environmentApi?: ProjectEnvironmentApi;
  enterpriseMode?: boolean;
  testID?: string;
};

const unreadable = (): Promise<never> => Promise.reject(new Error("environment unavailable"));
const NO_API: ProjectEnvironmentApi = {
  fetchProjectEnvironment: unreadable,
  reloadProjectEnvironment: unreadable,
  updateProjectEnvironment: unreadable,
};

const failureText = (reason: string): string => {
  switch (reason) {
    case "timeout": return t("settings.projects.environment.status.timeout");
    case "unrecognized-output": return t("settings.projects.environment.status.unrecognizedOutput");
    case "spawn": return t("settings.projects.environment.status.spawn");
    case "output-too-large": return t("settings.projects.environment.status.outputTooLarge");
    default: return t("settings.projects.environment.status.failed");
  }
};

const statusTextOf = (status: EnvironmentCommandStatus | null): string | null => {
  if (!status) return null;
  if (status.state === "applied") {
    return status.count === 1
      ? t("settings.projects.environment.status.appliedSingle")
      : t("settings.projects.environment.status.appliedPlural", { count: status.count });
  }
  if (status.reason === "exit") {
    return status.exitCode === null || status.exitCode === undefined
      ? t("settings.projects.environment.status.stopped")
      : t("settings.projects.environment.status.exitCode", { code: status.exitCode });
  }
  return failureText(status.reason);
};

export function ProjectEnvironmentSection(props: ProjectEnvironmentSectionProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const api = () => props.environmentApi ?? NO_API;
  const load = signal<LoadState>({ state: "loading" });
  const commandDraft = signal("");
  const busy = signal(false);

  const applyEnvironment = (environment: ProjectEnvironment) => {
    load.set({ state: "ready", environment });
    commandDraft.set(environment.command ?? "");
  };

  effect(() => {
    const projectId = props.projectRef.id;
    const fetchEnvironment = api().fetchProjectEnvironment;
    let cancelled = false;
    untracked(() => {
      load.set({ state: "loading" });
      fetchEnvironment(projectId)
        .then((environment) => {
          if (!cancelled) applyEnvironment(environment);
        })
        .catch(() => {
          if (!cancelled) load.set({ state: "failed" });
        });
    });
    return () => {
      cancelled = true;
    };
  });

  const save = async (patch: EnvironmentUpdate, projectId = untracked(() => props.projectRef.id)): Promise<boolean> => {
    reportSettingsSaveState("saving");
    try {
      const environment = await api().updateProjectEnvironment(projectId, patch);
      if (patch.command !== undefined) applyEnvironment(environment);
      else load.set({ state: "ready", environment });
      reportSettingsSaveState("saved");
      return true;
    } catch {
      reportSettingsSaveState("error");
      toast.error(t("settings.environment.editor.saveFailed"));
      return false;
    }
  };

  const environment = () => {
    const current = load();
    return current.state === "ready" ? current.environment : null;
  };
  const storedCommand = () => environment()?.command ?? "";
  const commandChanged = () => commandDraft().trim() !== storedCommand();

  const handleSaveCommand = async () => {
    const projectId = untracked(() => props.projectRef.id);
    busy.set(true);
    try {
      const draft = untracked(commandDraft).trim();
      const saved = await save({ command: draft || null }, projectId);
      if (saved && draft) {
        applyEnvironment(await api().reloadProjectEnvironment(projectId));
      }
    } catch {
      toast.error(t("settings.projects.environment.runFailed"));
    } finally {
      busy.set(false);
    }
  };

  const handleRunAgain = async () => {
    busy.set(true);
    try {
      applyEnvironment(await api().reloadProjectEnvironment(props.projectRef.id));
    } catch {
      toast.error(t("settings.projects.environment.runFailed"));
    } finally {
      busy.set(false);
    }
  };

  const status = () => environment()?.status ?? null;
  const statusText = computed(() => statusTextOf(status()));
  const disabled = () => load().state !== "ready" || busy();
  const failed = computed(() => load().state === "failed");

  return (
    <SettingsSection
      testID={props.testID}
      title={t("settings.projects.environment.title")}
      info={t(props.enterpriseMode ? "settings.projects.environment.infoEnterprise" : "settings.projects.environment.info")}
      settingsItem="projects.environment"
    >
      <If
        when={failed()}
        else={
          <View class="gap-6">
            <EnvironmentVariablesEditor
              testID={id("variables")}
              names={environment()?.names ?? []}
              disabled={load().state !== "ready"}
              onSet={(name: string, value: string) => save({ variables: { [name]: value } })}
              onRemove={(name: string) => save({ variables: { [name]: null } })}
            />

            <View testID={id("command")} class="gap-2">
              <View class="flex-row items-center gap-1.5">
                <Text class={SETTINGS_FIELD_LABEL_CLASS}>{t("settings.projects.environment.command.label")}</Text>
                <SettingsInfoHint testID={id("command-info")}>{t("settings.projects.environment.command.info")}</SettingsInfoHint>
              </View>
              <View class="w-full max-w-[32rem] flex-row flex-wrap items-center gap-2">
                <Input
                  testID={id("command-input")}
                  value={commandDraft()}
                  onChange={(value) => commandDraft.set(value)}
                  onSubmit={() => void handleSaveCommand()}
                  placeholder="direnv export json"
                  label={t("settings.projects.environment.command.label")}
                  disabled={disabled()}
                  class="h-8 min-w-0 flex-1"
                  inputClass="font-mono text-[12px]"
                />
                <If
                  when={commandChanged()}
                  else={
                    <If when={storedCommand()}>
                      <Button
                        testID={id("command-run")}
                        variant="outline"
                        size="xs"
                        disabled={disabled()}
                        class="shrink-0 !font-normal"
                        label={t("settings.projects.environment.command.runAgain")}
                        onPress={() => void handleRunAgain()}
                      />
                    </If>
                  }
                >
                  <Button
                    testID={id("command-save")}
                    size="xs"
                    disabled={disabled()}
                    class="shrink-0 !font-normal"
                    label={t("settings.environment.editor.save")}
                    onPress={() => void handleSaveCommand()}
                  />
                </If>
              </View>
              <If when={storedCommand() && statusText()}>
                <Text
                  testID={id("command-status")}
                  class={status()?.state === "failed" ? "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error" : SETTINGS_HELPER_CLASS}
                >
                  {statusText() ?? ""}
                </Text>
              </If>
            </View>

            {props.enterpriseMode ? null : (
              <SettingsCheckboxRow
                testID={id("agents")}
                checked={environment()?.agents ?? true}
                onChange={(checked: boolean) => void save({ agents: checked })}
                label={t("settings.projects.environment.agents.label")}
                description={t("settings.projects.environment.agents.description")}
                disabled={disabled()}
              />
            )}

            <SavedSecretsList
              testID={id("secrets")}
              names={environment()?.secrets ?? []}
              disabled={disabled()}
              onRemove={(name: string) => void save({ secrets: { [name]: null } })}
            />
          </View>
        }
      >
        <Text testID={id("load-failed")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">{t("settings.environment.editor.loadFailed")}</Text>
      </If>
    </SettingsSection>
  );
}
