import { ProjectActionsTab } from "@/components/sections/projects/ProjectActionsTab";
import { I18nProvider } from "@/lib/i18n";

import { projectActionsTabStates } from "../../../src/ui/project-actions-tab.states";
import { Tagger } from "./tag";

const done = () => Promise.resolve(true);
const write = {
  personalActions: done,
  sharedActions: done,
  hiddenSharedActionIds: done,
  personalCommands: done,
  sharedCommands: done,
  personalTeardownCommands: done,
  sharedTeardownCommands: done,
};
const reload = () => Promise.resolve();

const ids = ["dev", "lint", "deploy"];

const tag = (root: HTMLElement) => {
  for (const { id } of projectActionsTabStates) {
    const section = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!section) continue;
    section.setAttribute("data-testid", id);
    const list = section.querySelector("ul");
    list?.setAttribute("data-testid", `${id}-list`);
    section.querySelector("p.typography-meta")?.setAttribute("data-testid", `${id}-invalid`);
    Array.from(list?.children ?? []).forEach((row, index) => {
      const buttons = row.querySelectorAll("button");
      if (index === (list?.children.length ?? 0) - 1) {
        buttons[0]?.setAttribute("data-testid", `${id}-new`);
        return;
      }
      const name = row.querySelector(".typography-ui-label")?.textContent ?? "";
      const action = ids.find((candidate) => name.toLowerCase().startsWith(candidate)) ?? (name.startsWith("Dev") ? "dev" : name.startsWith("Lint") ? "lint" : "deploy");
      row.setAttribute("data-testid", `${id}-action-${action}`);
      buttons[0]?.setAttribute("data-testid", `${id}-action-${action}-edit`);
      buttons[1]?.setAttribute("data-testid", `${id}-action-${action}-menu-trigger`);
      row.querySelector(".typography-ui-label")?.setAttribute("data-testid", `${id}-action-${action}-name`);
      row.querySelector(".font-mono")?.setAttribute("data-testid", `${id}-action-${action}-command`);
    });
  }
};

export function ProjectActionsTabFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {projectActionsTabStates.map(({ id, width, direction, load }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <ProjectActionsTab setupState={{ load, reload, write }} />
          </div>
        ))}
      </div>
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
