import { useState } from "react";

import { ProjectWorktreesTab } from "@/components/sections/projects/ProjectWorktreesTab";
import { listSetupCommands } from "@/components/sections/projects/projectSetupModel";
import type { ProjectSetupState } from "@/components/sections/projects/useProjectSetup";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { projectWorktreesTabStates } from "../../../src/ui/project-worktrees-tab.states";
import type { ProjectWorktreesTabState } from "../../../src/ui/project-worktrees-tab.states";
import { Tagger } from "./tag";

const saved = () => Promise.resolve(true);

const setupStateOf = (state: ProjectWorktreesTabState): ProjectSetupState => ({
  load: state.load,
  reload: () => Promise.resolve(),
  write: {
    personalActions: saved,
    sharedActions: saved,
    hiddenSharedActionIds: saved,
    personalCommands: saved,
    sharedCommands: saved,
    personalTeardownCommands: saved,
    sharedTeardownCommands: saved,
  },
});

const tagParts = (root: HTMLElement) => {
  for (const state of projectWorktreesTabStates) {
    const tab = root.querySelector(`[data-testid="${state.id}"]`);
    if (!tab || state.load.state !== "ready") continue;
    const setupCount = listSetupCommands(state.load.setup, "setup").length;
    tab.querySelectorAll("li").forEach((row, index) => {
      const id = index < setupCount ? `${state.id}-setup-commands-command-${index + 1}` : `${state.id}-teardown-commands-command-${index - setupCount + 1}`;
      row.setAttribute("data-testid", id);
      row.querySelector("input")?.setAttribute("data-testid", `${id}-input`);
      row.querySelector("button")?.setAttribute("data-testid", `${id}-menu`);
    });
    const buttons = [...tab.querySelectorAll("button")].filter((button) => !button.closest("li"));
    const adds = buttons.filter((button) => button.querySelector("svg") && button.textContent?.trim() === "Add command");
    adds[0]?.setAttribute("data-testid", `${state.id}-setup-commands-add`);
    adds[1]?.setAttribute("data-testid", `${state.id}-teardown-commands-add`);
    if (state.manage) buttons.at(-1)?.setAttribute("data-testid", `${state.id}-manage-open`);
  }
};

function State({ state }: { state: ProjectWorktreesTabState }) {
  const [setupState] = useState(() => setupStateOf(state));
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <div data-testid={state.id} style={{ display: "flex", flexDirection: "column" }}>
        <ProjectWorktreesTab projectRef={{ id: "repo", path: "/repo" }} setupState={setupState} onOpenWorktrees={state.manage ? () => undefined : undefined} />
      </div>
    </div>
  );
}

export function ProjectWorktreesTabFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {projectWorktreesTabStates.map((state) => (
            <State key={state.id} state={state} />
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
