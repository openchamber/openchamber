import { cleanup, View, host, platform, signal } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import dictionary from "../../src/lib/i18n/catalogs/de.json";
import { Button } from "../../src/ui/button";
import { locale } from "../../src/lib/i18n";
import { ProjectActionAgentBadge, ProjectActionRunIndicator } from "../../src/ui/project-action-run-indicator";
import { projectActionRunIndicatorLocale, projectActionRunIndicatorStates } from "../../src/ui/project-action-run-indicator.states";
import { probe } from "../probe";

export function ProjectActionRunIndicatorFixture() {
  const previousLocale = locale();
  const lifecycle = host.params.case === "project-action-run-indicator-attribution-changed";
  const attributed = signal(true);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  addTranslations({
    [projectActionRunIndicatorLocale]: {
      "projectActions.menu.agentBadge": dictionary["projectActions.menu.agentBadge"],
      "projectActions.run.startedByAgent": dictionary["projectActions.run.startedByAgent"],
    },
  });
  setLocale(projectActionRunIndicatorLocale);
  cleanup(() => setLocale(previousLocale));

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {projectActionRunIndicatorStates.filter(({ id }) => !lifecycle || id === "project-action-run-indicator-running-large").map(({ id, width, direction, props, startedByAgent }) => (
        <View testID={`${id}-frame`} class="min-h-4 flex-row items-center gap-1" style={{ width, direction }}>
          <ProjectActionAgentBadge testID={`${id}-badge`} run={props.run} startedByAgent={startedByAgent && attributed()} />
          <ProjectActionRunIndicator testID={id} {...props} />
        </View>
      ))}
      {lifecycle ? <Button testID="project-action-run-indicator-source" size="xs" label="Toggle agent attribution" onPress={() => attributed.set(!attributed())} /> : null}
    </View>
  );
}
