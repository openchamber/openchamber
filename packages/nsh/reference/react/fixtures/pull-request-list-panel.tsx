import { useCallback, useLayoutEffect, useState } from "react";

import { PullRequestListPanel } from "@/components/views/git/PullRequestListPanel";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";

import { gitlabDescriptor, pullRequestComparison, pullRequestListPanelStates } from "../../../src/ui/pull-request-list-panel.states";
import { Tag, Tagger } from "./tag";

const noop = () => {};

export function PullRequestListPanelFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useSourceControlProviderRegistry.setState({ byId: new Map([[gitlabDescriptor.id, gitlabDescriptor]]), ordered: [gitlabDescriptor], status: "ready", holdsList: true });
    setReady(true);
  }, []);
  const apply = useCallback((root: HTMLElement) => {
    for (const state of pullRequestListPanelStates) {
      const panel = root.querySelector(`[data-testid="${state.id}"]`);
      if (!panel) continue;
      panel.querySelector("input")?.setAttribute("data-testid", `${state.id}-search`);
      const header = panel.firstElementChild;
      const headerButtons = header ? Array.from(header.querySelectorAll("button")) : [];
      headerButtons[headerButtons.length - 1]?.setAttribute("data-testid", `${state.id}-refresh`);
      header?.querySelector('button[aria-haspopup="menu"]')?.setAttribute("data-testid", `${state.id}-filter`);
      panel.querySelectorAll("li > button").forEach((button, index) => {
        const pr = (state.comparison.visiblePrs ?? [])[index];
        if (pr) button.setAttribute("data-testid", `${state.id}-pr-${pr.project.owner}/${pr.project.name}#${pr.number}`);
      });
    }
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {pullRequestListPanelStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
              <Tag id={state.id}>
                <PullRequestListPanel comparison={pullRequestComparison(state.comparison)} onSelect={noop} focusSelected={state.focusSelected} onFocused={noop} />
              </Tag>
            </div>
          ))}
        </div>
        <Tagger apply={apply} />
      </TooltipProvider>
    </I18nProvider>
  );
}
