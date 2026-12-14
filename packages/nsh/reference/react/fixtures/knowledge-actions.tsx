import { useLayoutEffect } from "react";

import { KnowledgeMenu, KnowledgePinToggle, KnowledgeRowContextMenu } from "@/components/session/project-context/KnowledgeActions";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { knowledgeActionsItems, knowledgeActionsStates } from "../../../src/ui/knowledge-actions.states";
import { PortalsInFixture } from "./portals";
import { Tag } from "./tag";

const noop = () => {};

const items = knowledgeActionsItems.map((item) => ({ ...item, onSelect: noop }));

function MenuTagger() {
  useLayoutEffect(() => {
    const apply = () => {
      for (const state of knowledgeActionsStates) {
        if (state.kind === "pin") continue;
        const trigger = document.querySelector(`[data-testid="${state.id}"]`);
        const expanded = state.kind === "menu" ? trigger?.getAttribute("aria-expanded") === "true" : true;
        if (!expanded) continue;
        for (const popup of document.querySelectorAll("[role=menu]")) {
          const rows = Array.from(popup.querySelectorAll("[role=menuitem]"));
          if (rows.length !== knowledgeActionsItems.length) continue;
          if (popup.querySelector("[data-testid]") && !popup.querySelector(`[data-testid^="${state.id}-item-"]`)) continue;
          popup.setAttribute("data-testid", `${state.id}-menu`);
          rows.forEach((row, index) => row.setAttribute("data-testid", `${state.id}-item-${knowledgeActionsItems[index]?.id ?? index}`));
          break;
        }
      }
    };
    const observer = new MutationObserver(() => {
      observer.disconnect();
      apply();
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
    });
    apply();
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function KnowledgeActionsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {knowledgeActionsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <div data-testid={`${state.id}-row`} className="group/knowledge flex items-center gap-1">
                <Tag id={state.id}>
                  {state.kind === "pin" ? (
                    <KnowledgePinToggle pinned={state.pinned} alwaysVisible={state.alwaysVisible} onToggle={noop} />
                  ) : state.kind === "menu" ? (
                    <KnowledgeMenu items={items} disabled={state.disabled} alwaysVisible={state.alwaysVisible} />
                  ) : (
                    <KnowledgeRowContextMenu
                      items={items}
                      disabled={state.disabled}
                      render={<div className="min-w-0 flex-1 rounded-md px-2 py-1 hover:bg-interactive-hover" />}
                    >
                      <span className="block truncate text-[13.5px] leading-[20px]">{state.row}</span>
                    </KnowledgeRowContextMenu>
                  )}
                </Tag>
              </div>
            </div>
          ))}
        </div>
        <MenuTagger />
        <PortalsInFixture />
      </TooltipProvider>
    </I18nProvider>
  );
}
