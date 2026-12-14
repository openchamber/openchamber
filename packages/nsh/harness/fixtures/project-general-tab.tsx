import { host, platform, View } from "nsh";

import { ProjectGeneralTab } from "../../src/ui/project-general-tab";
import type { ProjectGeneralForm, ProjectGeneralSetupState } from "../../src/ui/project-general-tab";
import { PROJECT_GENERAL_REF, projectGeneralSetup, projectGeneralTabStates } from "../../src/ui/project-general-tab.states";
import type { ProjectGeneralTabState } from "../../src/ui/project-general-tab.states";
import { probe } from "../probe";

const formOf = (state: ProjectGeneralTabState): ProjectGeneralForm => ({
  project: state.withProject ? { id: PROJECT_GENERAL_REF.id, path: PROJECT_GENERAL_REF.path } : null,
  parsedDefaultModel: { providerId: "", modelId: "" },
  defaultVariant: undefined,
  defaultAgent: undefined,
  setDefaultAgent: (agent) => probe(`${state.id}:agent:${agent ?? ""}`)(),
  handleDefaultModelChange: (providerId, modelId) => probe(`${state.id}:model:${providerId}/${modelId}`)(),
  handleDefaultVariantChange: (variant) => probe(`${state.id}:variant:${variant ?? ""}`)(),
});

const setupOf = (state: ProjectGeneralTabState): ProjectGeneralSetupState => ({
  load: state.load === "ready" ? { state: "ready", setup: projectGeneralSetup(state) } : { state: state.load },
  reload: async () => probe(`${state.id}:reload`)(),
});

export function ProjectGeneralTabFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {projectGeneralTabStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <View testID={state.id} class="flex-col">
            <ProjectGeneralTab
              testID={state.id}
              form={formOf(state)}
              projectRef={PROJECT_GENERAL_REF}
              setupState={setupOf(state)}
              updateProjectSetup={async (_ref, patch) => {
                probe(`${state.id}:notesTodos:${String(patch.notesTodosInRepository)}`)();
                return true;
              }}
              updateSharedProjectSetup={async (_ref, patch) => {
                probe(`${state.id}:plansDir:${patch.plansDir ?? ""}`)();
                return true;
              }}
              ensureSharedSetupTrusted={async () => probe(`${state.id}:trust`)()}
              resetSharedSetupTrust={async () => {
                probe(`${state.id}:untrust`)();
                return true;
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
