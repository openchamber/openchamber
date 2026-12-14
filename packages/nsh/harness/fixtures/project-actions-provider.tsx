import { context, effect, host, platform, signal, Text, View } from "nsh";
import type { Accessor } from "nsh";

import { probe } from "../probe";
import { locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ProjectActionsProvider, type ProjectActionsScopeProps } from "../../src/ui/project-actions-provider";
import { projectActionsFixtureLocale, projectActionsProviderStates, scopeLocalDirectory, scopeModes, scopeProject, scopeRemoteDirectory } from "../../src/ui/project-actions-provider.states";
import type { ScopeMode } from "../../src/ui/project-actions-provider.states";

const ScopeInput = context<Accessor<string>>(() => "");

function InspectScope(props: ProjectActionsScopeProps) {
  effect(() => { probe(`scope:${JSON.stringify([props.projectRef, props.directory])}`)(); });
  const value = () => JSON.stringify([Boolean(props.projectRef && props.directory), props.directory]);
  return <ScopeInput.Provider value={value}>{props.children}</ScopeInput.Provider>;
}

function InspectChild() {
  const scopeInput = ScopeInput();
  return <Text testID="project-actions-provider-scope-value">{scopeInput()}</Text>;
}

const contextValue = { projectRef: scopeProject, directory: scopeLocalDirectory };

function ScopeFixture() {
  const mode = signal<ScopeMode>("none");
  const context = () => mode() === "none" || mode() === "ready-without-owner" ? null : contextValue;
  const draft = () => {
    if (mode() === "preparing") return { kind: "preparing" } as const;
    if (mode() === "ready" || mode() === "ready-without-owner") return { kind: "ready", directory: scopeRemoteDirectory } as const;
    return null;
  };
  return (
    <View testID="project-actions-provider-scope" class="items-start gap-2">
      <View class="flex-row flex-wrap gap-2">
        {scopeModes.map((next) => <Button testID={`project-scope-${next}`} label={next} onPress={() => mode.set(next)} />)}
      </View>
      <ProjectActionsProvider context={context()} draftSpace={draft()} scope={InspectScope}>
        <InspectChild />
      </ProjectActionsProvider>
    </View>
  );
}

export function ProjectActionsProviderFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(projectActionsFixtureLocale);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {locale() === projectActionsFixtureLocale && projectActionsProviderStates.map(({ id, width, direction, message }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ProjectActionsProvider>
            {message ? <View testID={id} class="bg-muted"><Text class="text-start text-[14px] leading-[20px]">{t(message)}</Text></View> : null}
          </ProjectActionsProvider>
        </View>
      ))}
      <ScopeFixture />
    </View>
  );
}
