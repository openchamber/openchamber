import { host, platform, signal, View } from "nsh";

import { useProjectsStore } from "@/stores/useProjectsStore";

import { showLocale } from "../../src/lib/i18n";
import { ProjectRepositorySection } from "../../src/ui/project-repository-section";
import {
  projectRepositoryFixtureLocale,
  projectRepositorySectionStates,
  repositoryFixtureProjects,
} from "../../src/ui/project-repository-section.states";
import { probe } from "../probe";

export function ProjectRepositorySectionFixture() {
  useProjectsStore.setState({ projects: repositoryFixtureProjects });
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const ready = signal(false);
  const locale = host.params.english ? "en" : projectRepositoryFixtureLocale;
  void showLocale(locale).then((loaded) => ready.set(loaded));

  return () => ready() ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {projectRepositorySectionStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="shrink-0" style={{ width, direction }}>
          <ProjectRepositorySection testID={id} {...props} />
        </View>
      ))}
    </View>
  ) : null;
}
