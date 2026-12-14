import { host, platform, signal, View } from "nsh";

import type { ProjectSetupState } from "@/components/sections/projects/useProjectSetup";

import { showLocale } from "../../src/lib/i18n";
import { ProjectSettingsPanel, displayIdentity, type ProjectSettingsPanelProps } from "../../src/ui/project-settings-panel";
import { environment, PANEL, project, projectSettingsPanelState, setup } from "../../src/ui/project-settings-panel.states";
import { probe } from "../probe";

const accept = () => Promise.resolve(true);

const bindIdentity: NonNullable<ProjectSettingsPanelProps["bindProjectIdentity"]> = (readProject, save) => {
  const name = signal(readProject().label ?? "");
  return () => ({
    ...displayIdentity(readProject()),
    name: name(),
    setName: (label: string) => {
      name.set(label);
      if (!label.trim()) return;
      void save({ label: label.trim(), icon: null, color: null, iconBackground: null, defaultAgent: null, defaultModel: null, defaultVariant: null });
    },
  });
};

export function ProjectSettingsPanelFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = projectSettingsPanelState(String(host.params.unit ?? ""));
  const ready = signal(!state.locale);
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  const tab = signal(state.tab);
  const setupState: ProjectSetupState = {
    load: state.setup ? { state: state.setup } : { state: "ready", setup },
    reload: () => Promise.resolve(),
    write: {
      personalActions: accept,
      sharedActions: accept,
      hiddenSharedActionIds: accept,
      personalCommands: accept,
      sharedCommands: accept,
      personalTeardownCommands: accept,
      sharedTeardownCommands: accept,
    },
  };
  const readEnvironment = () => {
    if (state.environment === "loading") return new Promise<typeof environment>(() => undefined);
    if (state.environment === "failed") return Promise.reject(new Error("Environment unavailable"));
    return Promise.resolve(environment);
  };
  return () => ready() ? (
    <View testID="fixture" style={{ width: state.width ?? 760, height: 480, direction: state.locale === "ar" ? "rtl" : "ltr" }} class="bg-background">
      <ProjectSettingsPanel
        testID={PANEL}
        frame={state.frame}
        project={project}
        tab={tab()}
        onTabChange={(next) => { tab.set(next); probe(`tab:${next}`)(); }}
        onIdentitySave={(data) => probe(`save:${data.label}`)()}
        onCloseProject={state.close ? probe("close") : undefined}
        bindProjectIdentity={bindIdentity}
        setupState={setupState}
        vscodeRuntime={state.vscode}
        checkIsGitRepository={accept}
        environmentApi={{ fetchProjectEnvironment: readEnvironment, reloadProjectEnvironment: readEnvironment, updateProjectEnvironment: readEnvironment }}
      />
    </View>
  ) : null;
}
