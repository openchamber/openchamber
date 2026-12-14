import { useState } from "react";

import { DraftWelcome } from "@/components/chat/column/DraftWelcome";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { DRAFT_PROJECT, draftWelcomeStates } from "../../../src/ui/draft-welcome.states";
import { Tag, Tagger } from "./tag";

function installDraft() {
  useProjectsStore.setState({ projects: [{ ...DRAFT_PROJECT }], activeProjectId: DRAFT_PROJECT.id });
  const draft = useSessionUIStore.getState().newSessionDraft;
  useSessionUIStore.setState({ newSessionDraft: { ...draft, open: true, target: "project", selectedProjectId: DRAFT_PROJECT.id, lead: true } });
  return null;
}

const tagParts = (root: HTMLElement) => {
  for (const { id } of draftWelcomeStates) {
    const unit = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!unit) continue;
    const tag = (element: Element | null | undefined, part: string) => {
      if (element && element.getAttribute("data-testid") !== `${id}-${part}`) element.setAttribute("data-testid", `${id}-${part}`);
    };
    const heading = unit.querySelector("h1");
    tag(heading, "heading");
    tag(heading?.querySelector(":scope > span.font-medium"), "project");
    tag(heading?.nextElementSibling, "starters");
  }
};

export function DraftWelcomeFixture() {
  useState(installDraft);
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {draftWelcomeStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height, display: "flex", flexDirection: "column" }}>
              <Tag id={state.id}>
                <DraftWelcome exiting={state.exiting} />
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
