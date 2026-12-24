import { ProjectGeneralTab } from "@/components/sections/projects/ProjectGeneralTab";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider } from "@/lib/i18n";
import { useConfigStore } from "@/stores/useConfigStore";

import { PROJECT_GENERAL_REF, projectGeneralSetup, projectGeneralTabStates } from "../../../src/ui/project-general-tab.states";
import type { ProjectGeneralTabState } from "../../../src/ui/project-general-tab.states";
import { Tagger } from "./tag";

const noop = () => {};

useConfigStore.setState({ loadProviders: async () => undefined, loadAgents: async () => true });

const formOf = (state: ProjectGeneralTabState) => ({
  project: state.withProject ? { id: PROJECT_GENERAL_REF.id, path: PROJECT_GENERAL_REF.path } : null,
  parsedDefaultModel: { providerId: "", modelId: "" },
  defaultVariant: undefined,
  defaultAgent: undefined,
  setDefaultAgent: noop,
  handleDefaultModelChange: noop,
  handleDefaultVariantChange: noop,
});

const setupOf = (state: ProjectGeneralTabState) => ({
  load: state.load === "ready" ? { state: "ready", setup: projectGeneralSetup(state) } : { state: state.load },
  reload: async () => {},
  write: {},
});

function tag(root: HTMLElement) {
  for (const state of projectGeneralTabStates) {
    const unit = root.querySelector(`[data-testid="${state.id}"]`);
    if (!unit) continue;
    const sections = [...unit.querySelectorAll(":scope > section")];
    for (const section of sections) {
      if (section.querySelector('[data-settings-item="projects.default-agent"]')) section.setAttribute("data-testid", `${state.id}-chat-defaults`);
      else if (section.getAttribute("data-settings-item") === "projects.shared") section.setAttribute("data-testid", `${state.id}-team`);
      else if (section.querySelector('[data-settings-item="projects.notes-todos.repository"]')) section.setAttribute("data-testid", `${state.id}-notes-todos`);
    }
    const team = unit.querySelector(`[data-testid="${state.id}-team"]`);
    const content = team?.lastElementChild;
    content?.querySelector(":scope > p")?.setAttribute("data-testid", `${state.id}-team-description`);
    content?.querySelector(":scope > div.rounded-lg")?.setAttribute("data-testid", `${state.id}-trust`);
  }
}

export function ProjectGeneralTabFixture() {
  return (
    <ThemeSystemProvider>
      <I18nProvider>
        <Tagger apply={tag} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {projectGeneralTabStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <div data-testid={state.id} style={{ display: "flex", flexDirection: "column" }}>
                <ProjectGeneralTab form={formOf(state)} projectRef={PROJECT_GENERAL_REF} setupState={setupOf(state)} />
              </div>
            </div>
          ))}
        </div>
      </I18nProvider>
    </ThemeSystemProvider>
  );
}
