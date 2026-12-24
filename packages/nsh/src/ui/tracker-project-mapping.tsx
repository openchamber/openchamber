import { effect, signal, Text, untracked, View } from "nsh";

import { trackerSettingsCopy } from "@/components/sections/integrations/trackerSettingsCopy";
import { trackerProjectContainers } from "@/lib/trackers/projectMapping";
import type { TrackerAPI, TrackerContainerMapping, TrackerMappingResult, TrackerProviderId } from "@/lib/trackers/types";

import { Select } from "./select";
import { SettingsControlGroup, SettingsFieldRow, SETTINGS_FIELDS_STACK_CLASS, SETTINGS_SELECT_ROW_TRIGGER_CLASS } from "./settings-section";
import { t, template } from "../lib/i18n";

type MappingView = { defaultProjectPath: string | null; containers: TrackerContainerMapping[] };

export type TrackerMappingProject = { id: string; path: string; label?: string | null };

export type SettingsSaveState = "saving" | "saved" | "error";

export type TrackerProjectMappingProps = {
  trackers: Pick<TrackerAPI, "mappingGet" | "mappingSet">;
  providerId: TrackerProviderId;
  provider: string;
  accountId: string | null;
  projects?: readonly TrackerMappingProject[];
  onSaveStateChange?: (state: SettingsSaveState) => void;
  testID?: string;
};

const toView = (result: TrackerMappingResult): MappingView | null =>
  result.connected ? { defaultProjectPath: result.defaultProjectPath, containers: trackerProjectContainers(result.containers) } : null;

const NONE = "__none__";
const INHERIT = "__inherit__";

export function TrackerProjectMapping(props: TrackerProjectMappingProps) {
  const mapping = signal<MappingView | null>(null);
  const loadFailed = signal(false);
  const isSaving = signal(false);
  const copy = () => trackerSettingsCopy(props.providerId).mapping;
  const projects = () => props.projects ?? [];
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  effect(() => {
    void props.accountId;
    const providerId = props.providerId;
    const trackers = props.trackers;
    let cancelled = false;
    untracked(() => {
      void trackers
        .mappingGet(providerId)
        .then((result) => {
          if (cancelled) return;
          mapping.set(toView(result));
          loadFailed.set(false);
        })
        .catch(() => {
          if (!cancelled) loadFailed.set(true);
        });
    });
    return () => {
      cancelled = true;
    };
  });

  const saveMapping = async (next: MappingView) => {
    const containerProjectPaths: { [containerId: string]: string } = {};
    for (const container of next.containers) {
      if (container.projectPath) containerProjectPaths[container.id] = container.projectPath;
    }
    const { providerId, accountId, onSaveStateChange } = props;
    const shown = () => props.providerId === providerId && props.accountId === accountId;
    isSaving.set(true);
    onSaveStateChange?.("saving");
    try {
      const saved = toView(
        await props.trackers.mappingSet(providerId, { defaultProjectPath: next.defaultProjectPath ?? null, containerProjectPaths }),
      );
      if (!saved) {
        if (shown()) mapping.set(null);
        onSaveStateChange?.("error");
        return;
      }
      if (shown()) {
        mapping.set(saved);
        loadFailed.set(false);
      }
      onSaveStateChange?.("saved");
    } catch {
      onSaveStateChange?.("error");
    } finally {
      isSaving.set(false);
    }
  };

  const projectLabel = (path: string) => projects().find((entry) => entry.path === path)?.label?.trim() || path;

  const projectOptions = (current: string | null, first: { value: string; title: string }) => [
    first,
    ...(current && !projects().some((entry) => entry.path === current) ? [{ value: current, title: current }] : []),
    ...projects().map((project) => ({ value: project.path, title: projectLabel(project.path) })),
  ];

  const note = (id: string, text: string) => (
    <Text testID={partID(id)} class="text-[12px] leading-[16px] text-muted-foreground">
      {text}
    </Text>
  );

  const locked = () => isSaving() || projects().length === 0;
  const noneLabel = () => template(copy().defaultProjectNone);
  const useDefault = () => template(copy().containerUseDefault);
  const saveDefault = (value: string) => {
    const current = mapping();
    if (current) void saveMapping({ ...current, defaultProjectPath: value === NONE ? null : value });
  };
  const saveContainer = (id: string, value: string) => {
    const current = mapping();
    if (!current) return;
    void saveMapping({
      ...current,
      containers: current.containers.map((entry) => entry.id === id ? { ...entry, projectPath: value === INHERIT ? null : value } : entry),
    });
  };

  return (
    <>
      <If when={loadFailed() && !mapping()}>{note("load-failed", t(copy().loadFailed, { provider: props.provider }))}</If>
      <If when={mapping()}>
        <View testID={props.testID} class={SETTINGS_FIELDS_STACK_CLASS}>
          <If when={projects().length === 0}>{note("empty-projects", t(copy().emptyProjects, { provider: props.provider }))}</If>

          <SettingsFieldRow
            label={template(copy().defaultProject)}
            info={t(copy().defaultProjectInfo, { provider: props.provider })}
            settingsItem={`integrations.${props.providerId}.mapping`}
          >
            <Select
              testID={partID("default")}
              label={t(copy().defaultProjectAria, { provider: props.provider })}
              placeholder={noneLabel()}
              value={mapping()?.defaultProjectPath || NONE}
              disabled={locked()}
              triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
              options={projectOptions(mapping()?.defaultProjectPath ?? null, { value: NONE, title: noneLabel() })}
              renderValue={(option) => <Text>{!option || option.value === NONE ? noneLabel() : projectLabel(option.value)}</Text>}
              onValueChange={saveDefault}
            />
          </SettingsFieldRow>

          <SettingsControlGroup title={template(copy().containers)} info={template(copy().containersInfo)}>
            <If when={mapping()?.containers.length === 0}>{note("empty-containers", t(copy().emptyContainers, { provider: props.provider }))}</If>
            <If when={(mapping()?.containers.length ?? 0) > 0}>
              <View class={SETTINGS_FIELDS_STACK_CLASS}>
                <Each of={mapping()?.containers ?? []} key={(team) => team.id}>{(team) => {
                  const teamId = untracked(team).id;
                  return (
                    <SettingsFieldRow label={team().key ? `${team().key} · ${team().name}` : team().name}>
                      <Select
                        testID={partID(`container-${teamId}`)}
                        label={t(copy().containerAria, { team: team().key ?? team().name, provider: props.provider })}
                        placeholder={useDefault()}
                        value={team().projectPath || INHERIT}
                        disabled={locked()}
                        triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
                        options={projectOptions(team().projectPath, { value: INHERIT, title: useDefault() })}
                        renderValue={(option) => <Text>{!option || option.value === INHERIT ? useDefault() : projectLabel(option.value)}</Text>}
                        onValueChange={(value) => saveContainer(teamId, value)}
                      />
                    </SettingsFieldRow>
                  );
                }}</Each>
              </View>
            </If>
          </SettingsControlGroup>
        </View>
      </If>
    </>
  );
}
