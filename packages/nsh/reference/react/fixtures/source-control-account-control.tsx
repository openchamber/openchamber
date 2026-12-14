import { useLayoutEffect, useState } from "react";

import { SourceControlAccountControl } from "@/components/sourceControl/SourceControlAccountControl";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";

import { sourceControlAccountControlStates } from "../../../src/ui/source-control-account-control.states";
import { PortalsInFixture } from "./portals";
import { Tag } from "./tag";

function MenuTagger() {
  useLayoutEffect(() => {
    const apply = () => {
      for (const state of sourceControlAccountControlStates) {
        const trigger = document.querySelector(`[data-testid="${state.id}"]`);
        trigger?.querySelector("img")?.setAttribute("data-testid", `${state.id}-avatar`);
        if (trigger?.getAttribute("aria-expanded") !== "true") continue;
        const popup = document.getElementById(trigger.getAttribute("aria-controls") ?? "") ?? document.querySelector("[role=menu]");
        if (!popup) continue;
        popup.setAttribute("data-testid", `${state.id}-menu`);
        popup.querySelector("[role=group] > div, [role=menu] > div:first-child")?.setAttribute("data-testid", `${state.id}-accounts-title`);
        const rows = popup.querySelectorAll("[role=menuitem]");
        const accounts = state.status.status === "connected" ? state.status.accounts : [];
        rows.forEach((row, index) => {
          const account = accounts[index];
          if (account) row.setAttribute("data-testid", `${state.id}-account-${account.id}`);
        });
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

export function SourceControlAccountControlFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const github = githubLikeDescriptor();
    useSourceControlProviderRegistry.setState({ byId: new Map([[github.id, github]]), ordered: [github], status: "ready", holdsList: true });
    const { setStatus } = useSourceControlAuthStore.getState();
    for (const state of sourceControlAccountControlStates) setStatus({ ...state.identity, directory: undefined }, state.status);
    setReady(true);
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {sourceControlAccountControlStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <Tag id={state.id}>
                <SourceControlAccountControl identity={state.identity} />
              </Tag>
            </div>
          ))}
        </div>
        <MenuTagger />
        <PortalsInFixture />
      </TooltipProvider>
    </I18nProvider>
  );
}
