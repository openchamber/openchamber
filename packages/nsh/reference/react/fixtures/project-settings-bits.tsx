import { ProjectScopeChip, ProjectSetupUnavailable } from "@/components/sections/projects/ProjectSettingsBits";
import type { ProjectSetupState } from "@/components/sections/projects/useProjectSetup";
import { I18nProvider } from "@/lib/i18n";

import { projectSettingsBitsProjectSetupUnavailableStates, projectSettingsBitsStates } from "../../../src/ui/project-settings-bits.states";
import { Tag, Tagger } from "./tag";

const written = () => Promise.resolve(true);

const setupState = (load: "loading" | "failed"): ProjectSetupState => ({
  load: { state: load },
  reload: () => Promise.resolve(),
  write: {
    personalActions: written,
    sharedActions: written,
    hiddenSharedActionIds: written,
    personalCommands: written,
    sharedCommands: written,
    personalTeardownCommands: written,
    sharedTeardownCommands: written,
  },
});

const tagParts = (fixture: HTMLElement) => {
  for (const { id, load } of projectSettingsBitsProjectSetupUnavailableStates) {
    if (load !== "failed") continue;
    const root = fixture.querySelector(`[data-testid="${id}"]`);
    root?.querySelector("p")?.setAttribute("data-testid", `${id}-message`);
    root?.querySelector("button")?.setAttribute("data-testid", `${id}-retry`);
  }
};

export function ProjectScopeChipFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {projectSettingsBitsStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
            <Tag id={id}>
              <ProjectScopeChip {...props} />
            </Tag>
          </div>
        ))}
        {projectSettingsBitsProjectSetupUnavailableStates.map(({ id, width, direction, load }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <ProjectSetupUnavailable setupState={setupState(load)} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
