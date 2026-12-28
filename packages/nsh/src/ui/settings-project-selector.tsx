import { colorScheme, computed, signal, View } from "nsh";

import type { DraftTargetProject } from "@/components/chat/composer/state/useDraftTarget";
import type { SettingsTargetArea, useSettingsTarget } from "@/lib/settings/machine-target";
import { getDefaultTheme } from "@/lib/theme/themes";
import { useUIStore } from "@/stores/useUIStore";
import type { Theme } from "@/types/theme";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { projectRowText } from "./draft-project-label";
import { ProjectLabel, ProjectPickerSheet } from "./draft-target-selectors";
import { DropdownTrigger } from "./dropdown-trigger/dropdown-trigger";
import { FOCUS_FILL } from "./focus";
import { rowTooltip } from "./row-tooltip";
import { Select } from "./select";
import type { SelectOption } from "./select";

type SettingsProjectTarget = Pick<ReturnType<typeof useSettingsTarget>, "machine" | "directory" | "directories">;

export type SettingsProjectSelectorProps = {
  className?: string;
  area?: SettingsTargetArea;
  target?: SettingsProjectTarget;
  projectChoices?: readonly DraftTargetProject[];
  activeCheckout?: DraftTargetProject;
  onSelectTarget?: (area: SettingsTargetArea, machine: string | null, directory: string | null) => void;
  theme?: Theme;
  isVSCode?: boolean;
  testID?: string;
};

const GLOBAL_PROJECT_ID = "machine-only";
const GLYPH = "size-4 shrink-0";
const VALUE = "min-w-0 shrink pb-[0.1875rem]";

export function SettingsProjectSelector(props: SettingsProjectSelectorProps) {
  const mobile = select(useUIStore, (state) => state.isMobile);
  const open = signal(false);
  const hasTarget = computed(() => !props.isVSCode && Boolean(props.target?.directories.length || props.target?.directory));
  const global = () => ({ id: GLOBAL_PROJECT_ID, path: "", label: t("settings.common.scope.global") });
  const projects = (): readonly DraftTargetProject[] => [global(), ...(props.projectChoices ?? [])];
  const active = () => {
    const directory = props.target?.directory;
    if (!directory) return global();
    return projects().find((project) => project.path === directory) ?? props.activeCheckout ?? { id: directory, path: directory };
  };
  const theme = () => props.theme ?? getDefaultTheme(colorScheme() === "dark");
  const choose = (id: string) => {
    const project = projects().find((entry) => entry.id === id);
    if (project) props.onSelectTarget?.(props.area ?? "opencode", props.target?.machine ?? null, project.path || null);
  };
  const label = () => t("settings.shared.projectSelector.switchProjectAria");
  const projectLabel = (project: DraftTargetProject) => <ProjectLabel project={project} theme={theme()} glyphClass={GLYPH} />;
  const options = (): SelectOption[] => projects().map((project) => ({ value: project.id, title: project.label?.trim() || project.path, rowText: projectRowText(project) }));
  const renderOption = (option: SelectOption) => {
    const project = projects().find((candidate) => candidate.id === option.value);
    return project ? <View class="max-w-[24rem] shrink">{projectLabel(project)}</View> : null;
  };

  return (
    <>
      {hasTarget() ? (
        <View class={props.className ?? ""} tooltip={rowTooltip(t("settings.shared.projectSelector.switchProjectTitle"))}>
          {mobile() ? (
            <>
              <DropdownTrigger
                testID={props.testID}
                accessibilityLabel={label()}
                size="touch"
                onPress={() => open.set(true)}
                class={`w-full min-w-0 ${FOCUS_FILL}`}
                expanded={open()}
              >
                <View class="min-w-0 flex-1 pb-[0.1875rem] text-[13.5px] leading-[20px] font-medium max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{projectLabel(active())}</View>
              </DropdownTrigger>
              <ProjectPickerSheet
                testID={props.testID ? `${props.testID}-sheet` : undefined}
                open={open()}
                onClose={() => open.set(false)}
                projects={projects()}
                selectedProjectId={active().id}
                onSelectProject={choose}
                theme={theme()}
                title={t("settings.shared.projectSelector.sheetTitle")}
                searchPlaceholder={t("settings.shared.projectSelector.searchPlaceholder")}
              />
            </>
          ) : (
            <Select
              testID={props.testID}
              label={label()}
              options={options()}
              value={active().id}
              onValueChange={choose}
              fitContent
              triggerClass="w-full"
              renderValue={() => <View class={VALUE}>{projectLabel(active())}</View>}
              renderOption={renderOption}
            />
          )}
        </View>
      ) : null}
    </>
  );
}
