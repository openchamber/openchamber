import { useEffect } from "react";

import { NodePlanView } from "@/components/views/NodePlanView";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { nodePlanViewStates } from "../../../src/ui/node-plan-view.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of nodePlanViewStates) {
    const viewport = root.querySelector(`[data-testid="${id}-frame"] .overlay-scrollbar-target`);
    viewport?.setAttribute("data-testid", id);
    viewport?.querySelector("pre")?.setAttribute("data-testid", `${id}-content`);
  }
}

export function NodePlanViewFixture() {
  const locale = useI18nStore((state) => state.locale);
  useEffect(() => {
    void useI18nStore.getState().setLocale("fr");
  }, []);

  if (locale !== "fr") return null;
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {nodePlanViewStates.map(({ id, width, height, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ display: "flex", width, height }}>
            <NodePlanView {...props} />
          </div>
        ))}
      </div>
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
