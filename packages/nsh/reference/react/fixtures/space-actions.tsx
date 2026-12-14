import React, { useCallback, useLayoutEffect, useState } from "react";

import { SpaceActionsMenu, SpaceMenuItems } from "@/components/session/spaces/SpaceActions";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useSpacesStore } from "@/lib/spaces/spaces-store";

import { SPACE_ITEM_CLASS, SPACE_TRIGGER_CLASS, spaceActionsStates, spaceMenuOf } from "../../../src/ui/space-actions.states";
import { Tagger } from "./tag";

const slots = {
  Item: ({ className, disabled, onClick, children }: { className?: string; disabled?: boolean; onClick?: (event: React.MouseEvent) => void; children?: React.ReactNode }) => (
    <button type="button" disabled={disabled} className={[SPACE_ITEM_CLASS, className, disabled ? "opacity-50" : ""].filter(Boolean).join(" ")} onClick={onClick}>
      {children}
    </button>
  ),
  Separator: () => <div className="my-1 h-px bg-border" />,
};

export function SpaceActionsFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useSpacesStore.setState({
      journey: new Map(spaceActionsStates.map((state) => [state.id, {
        id: state.id,
        name: state.name,
        state: state.entry.state,
        damage: state.entry.damage,
        projectFolder: { found: true },
        projectDirectory: null,
        setup: null,
      }])),
      actions: new Map(spaceActionsStates.filter((state) => state.busy).map((state) => [state.id, { kind: "running" }])),
    });
    setReady(true);
  }, []);
  const apply = useCallback((root: HTMLElement) => {
    for (const state of spaceActionsStates) {
      const view = root.querySelector(`[data-testid="${state.id}"]`);
      if (!view || state.kind !== "items") continue;
      const omit = state.omit ?? [];
      const menu = spaceMenuOf(state.entry);
      const keys = [
        ...(menu.applicable && !omit.includes("apply") ? ["apply"] : []),
        "access",
        ...menu.actions.filter((action) => !omit.includes(action)),
      ];
      view.querySelectorAll("button").forEach((button, index) => {
        const key = keys[index];
        if (key) button.setAttribute("data-testid", `${state.id}-${key}`);
      });
    }
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {spaceActionsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              {state.kind === "items" ? (
                <div data-testid={state.id} className="flex flex-col">
                  <SpaceMenuItems spaceId={state.id} slots={slots} omit={state.omit} />
                </div>
              ) : (
                <span style={{ display: "contents" }} ref={(element) => element?.querySelector("button")?.setAttribute("data-testid", state.id)}>
                  <SpaceActionsMenu spaceId={state.id} label={state.name} className={SPACE_TRIGGER_CLASS} />
                </span>
              )}
            </div>
          ))}
        </div>
        <Tagger apply={apply} />
      </TooltipProvider>
    </I18nProvider>
  );
}
