import { effect, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";
import type { ProjectEntry } from "@/lib/api/types";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { SETTINGS_SECTION_TITLE_CLASS } from "./settings-section";
import { SettingsSidebarItem } from "./settings-sidebar-item";
import { SettingsSidebarLayout } from "./settings-sidebar-layout";

export type ProjectsSidebarProps = {
  onItemSelect?: () => void;
  projects?: readonly ProjectEntry[];
  vscode?: boolean;
  onAddProject?: () => void;
  renderProjectIcon?: (project: ProjectEntry, selected: boolean) => JSX.Element;
  testID?: string;
};

export function ProjectsSidebar(props: ProjectsSidebarProps) {
  const storedProjects = select(useProjectsStore, (state) => state.projects);
  const selectedId = select(useUIStore, (state) => state.settingsProjectsSelectedId);
  const projects = () => props.projects ?? storedProjects();
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const setSelectedId = (id: string | null) => snapshot(useUIStore).setSettingsProjectsSelectedId(id);

  effect(() => {
    const list = projects();
    const selected = selectedId();
    untracked(() => {
      if (list.length === 0) {
        if (selected !== null) setSelectedId(null);
        return;
      }
      if (selected && list.some((project) => project.id === selected)) return;
      setSelectedId(list[0]?.id ?? null);
    });
  });

  const icon = (project: ProjectEntry, selected: boolean) =>
    props.renderProjectIcon ? (
      props.renderProjectIcon(project, selected)
    ) : (
      <Icon name="folder" class={cx("h-4 w-4", selected ? "text-foreground" : "text-muted-foreground")} />
    );

  return (
    <SettingsSidebarLayout
      testID={props.testID}
      variant="background"
      header={
        <View testID={part("header")} class="border-b border-border px-3 pt-4 pb-3">
          <Text role="header" class={`${SETTINGS_SECTION_TITLE_CLASS} mb-3`}>
            {t("settings.page.projects.title")}
          </Text>
          <View class="flex-row items-center justify-between gap-2">
            <Text testID={part("total")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
              {t("settings.projects.sidebar.total", { count: projects().length })}
            </Text>
            {props.vscode ? null : (
              <Button
                testID={part("add")}
                variant="ghost"
                size="icon"
                class="h-7 w-7 -my-1 text-muted-foreground"
                accessibilityLabel={t("settings.projects.sidebar.actions.addProject")}
                onPress={() => props.onAddProject?.()}
              >
                <Icon name="add" class="size-4" />
              </Button>
            )}
          </View>
        </View>
      }
    >
      <Each of={projects()} key={(project) => project.id}>
        {(project) => {
          const selected = () => project().id === selectedId();
          return (
            <SettingsSidebarItem
              testID={part(`project-${project().id}`)}
              title={project().label || project().path}
              icon={icon(project(), selected())}
              selected={selected()}
              onSelect={() => {
                setSelectedId(project().id);
                props.onItemSelect?.();
              }}
            />
          );
        }}
      </Each>
    </SettingsSidebarLayout>
  );
}
