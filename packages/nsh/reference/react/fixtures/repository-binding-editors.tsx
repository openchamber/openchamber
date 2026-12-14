import { useState } from "react";

import { AdditionalRemoteGrants, AuxiliaryBindingSettings } from "@/components/sections/openchamber/RepositoryBindingEditors";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider } from "@/lib/i18n";
import { createWebAPIs } from "../../../../web/src/api/index";

import { REPOSITORY_BINDING_DIRECTORY, repositoryBindingEditorsStates } from "../../../src/ui/repository-binding-editors.states";
import { Tagger } from "./tag";

export function RepositoryBindingEditorsFixture() {
  const [api] = useState(() => createWebAPIs());
  return (
    <I18nProvider>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={api}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {repositoryBindingEditorsStates.map(({ id, width, direction, editor }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                {editor === "auxiliary" ? <AuxiliaryBindingSettings directory={REPOSITORY_BINDING_DIRECTORY} /> : <AdditionalRemoteGrants directory={REPOSITORY_BINDING_DIRECTORY} />}
              </div>
            ))}
            <Tagger
              apply={(root) => {
                for (const { id, editor } of repositoryBindingEditorsStates) {
                  const element = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
                  if (!element) continue;
                  element.setAttribute("data-testid", id);
                  if (editor !== "auxiliary") continue;
                  element.querySelector("button")?.setAttribute("data-testid", `${id}-trigger`);
                  const buttons = [...element.querySelectorAll("button")];
                  buttons.find((button) => button.textContent?.trim() === "Download again")?.setAttribute("data-testid", `${id}-retry`);
                  element.querySelector('button[role="combobox"]')?.setAttribute("data-testid", `${id}-parent-remote`);
                }
              }}
            />
          </div>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
