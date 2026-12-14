import { useLayoutEffect } from "react";

import { ProjectSettingsHeader } from "@/components/sections/projects/ProjectSettingsHeader";
import { useProjectIdentityForm } from "@/components/sections/projects/useProjectIdentityForm";

import { FIXTURE_PROJECT_ICONS, projectSettingsHeaderStates } from "../../../src/ui/project-settings-header.states";
import type { ProjectSettingsHeaderState } from "../../../src/ui/project-settings-header.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

function Header({ state }: { state: ProjectSettingsHeaderState }) {
  const form = useProjectIdentityForm(state.project);
  return <ProjectSettingsHeader form={form} />;
}

function AdoptPopups() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const adopt = () => {
      for (const child of [...document.body.children]) {
        if (child !== fixture && child.querySelector('[aria-label="Change icon and color"]')) fixture.append(child);
      }
    };
    adopt();
    const observer = new MutationObserver(adopt);
    observer.observe(document.body, { childList: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

const tagAll = (root: HTMLElement) => {
  for (const { id } of projectSettingsHeaderStates) {
    const header = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!header) continue;
    header.setAttribute("data-testid", id);
    header.querySelector('[data-settings-item="projects.icon"]')?.setAttribute("data-testid", `${id}-appearance`);
    header.querySelector('[data-settings-item="projects.name"]')?.setAttribute("data-testid", `${id}-name`);
    header.querySelector("p")?.setAttribute("data-testid", `${id}-path`);
  }
  const popup = root.querySelector('[role="dialog"][aria-label="Change icon and color"], [aria-label="Change icon and color"]:not([data-settings-item])');
  if (popup) {
    const owner = "project-settings-header-symbol";
    popup.setAttribute("data-testid", `${owner}-appearance-popup`);
    popup.querySelectorAll("button[aria-pressed]").forEach((button) => {
      const label = button.getAttribute("aria-label");
      const key = label === "Folder" ? "none" : FIXTURE_PROJECT_ICONS.find((entry) => entry.label === label)?.key ?? null;
      if (key) button.setAttribute("data-testid", `${owner}-symbol-${key}`);
    });
  }
};

export function ProjectSettingsHeaderFixture() {
  return (
    <LogoProviders>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {projectSettingsHeaderStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <Header state={state} />
          </div>
        ))}
        <AdoptPopups />
        <Tagger apply={tagAll} />
      </div>
    </LogoProviders>
  );
}
