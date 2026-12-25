import { Text } from "nsh";

import type { useProjectIdentity } from "@/hooks/useProjectIdentity";
import type { ProjectRef } from "@/lib/openchamberConfig";
import { createProjectIdFromPath } from "@/lib/projectId";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { SettingsSection, SETTINGS_HELPER_CLASS } from "./settings-section";

export type ProjectRepositorySectionProps = {
  projectRef: ProjectRef;
  load?: ReturnType<typeof useProjectIdentity>["load"];
  testID?: string;
};

export function ProjectRepositorySection(props: ProjectRepositorySectionProps) {
  const projects = select(useProjectsStore, (state) => state.projects);

  return () => {
    const load = props.load;
    if (load?.state !== "ready" || load.view.identity?.kind !== "git" || load.view.sharedWith.length === 0) return null;

    const entries = projects();
    const sharedProjects = load.view.sharedWith.map((id) => {
      const project = entries.find((entry) => entry.id === id || createProjectIdFromPath(entry.path) === id);
      return project?.label?.trim() || project?.path || id;
    }).join(", ");

    return (
      <SettingsSection
        testID={props.testID}
        title={t("settings.projects.repository.sharedTitle")}
        contentClass="space-y-0"
      >
        <Text
          testID={props.testID ? `${props.testID}-description` : undefined}
          class={`${SETTINGS_HELPER_CLASS} text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-start antialiased`}
        >
          {t("settings.projects.repository.shared", { projects: sharedProjects })}
        </Text>
      </SettingsSection>
    );
  };
}
