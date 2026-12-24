import { useState } from "react";

import { ProjectEnvironmentSection } from "@/components/sections/projects/ProjectEnvironmentSection";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { RELOADED_ENVIRONMENT, projectEnvironmentSectionStates } from "../../../src/ui/project-environment-section.states";
import { Tag, Tagger } from "./tag";

const PREFIX = "/api/environment/projects/";
const json = (text: string) => Promise.resolve(new Response(text, { status: 200, headers: { "Content-Type": "application/json" } }));

function installEnvironment() {
  const pageFetch = window.fetch.bind(window);
  Object.assign(window, {
    fetch: (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(new Request(input).url);
      if (!url.pathname.startsWith(PREFIX)) return pageFetch(input, init);
      const [projectId, action] = decodeURIComponent(url.pathname.slice(PREFIX.length)).split("/");
      const state = projectEnvironmentSectionStates.find((candidate) => candidate.projectId === projectId);
      if (!state || state.environment === "fail") return Promise.resolve(new Response(JSON.stringify({ error: "unreadable" }), { status: 500 }));
      if (state.environment === "pending") return new Promise<Response>(() => {});
      return json(JSON.stringify(action === "reload" ? RELOADED_ENVIRONMENT : state.environment));
    },
  });
  return null;
}

const tagParts = (root: HTMLElement) => {
  for (const { id } of projectEnvironmentSectionStates) {
    const unit = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!unit) continue;
    const tag = (element: Element | null | undefined, part: string) => {
      if (element && element.getAttribute("data-testid") !== `${id}-${part}`) element.setAttribute("data-testid", `${id}-${part}`);
    };
    tag([...unit.querySelectorAll("p")].find((paragraph) => paragraph.textContent?.startsWith("Couldn't read")), "load-failed");
    const field = unit.querySelector('input[aria-label="Environment command"]');
    const form = field?.closest("form");
    const command = form?.parentElement;
    tag(command, "command");
    tag(field, "command-input");
    for (const button of form?.querySelectorAll("button") ?? []) {
      tag(button, button.textContent === "Save" ? "command-save" : "command-run");
    }
    tag(command?.querySelector(":scope > p"), "command-status");
    const blocks = command?.parentElement ? [...command.parentElement.children] : [];
    tag(blocks[0], "variables");
    tag(blocks[0]?.querySelector(":scope > p"), "variables-empty");
    const agents = unit.querySelector('[role="button"][aria-pressed]');
    tag(agents, "agents");
    tag(agents?.lastElementChild?.lastElementChild, "agents-description");
    if (blocks.at(-1) !== agents) tag(blocks.at(-1), "secrets");
  }
};

export function ProjectEnvironmentSectionFixture() {
  useState(installEnvironment);
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {projectEnvironmentSectionStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <Tag id={state.id}>
                <ProjectEnvironmentSection projectRef={{ id: state.projectId, path: `/home/dev/${state.projectId}` }} />
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
