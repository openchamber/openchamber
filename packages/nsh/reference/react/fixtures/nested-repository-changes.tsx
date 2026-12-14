import { useLayoutEffect, useState } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { NestedRepositoryChanges } from "@/components/views/diffView/NestedRepositoryChanges";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { GitPathUnavailableError } from "@/lib/api/git-path-diff";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { createWebAPIs } from "../../../../web/src/api/index";
import { directory, findKeyPrefix, fixtureGit, nestedChangesState } from "../../../src/ui/nested-repository-changes.states";
import { PortalsInFixture } from "./portals";
import { Tag } from "./tag";
import { Tagger } from "./tag";

const state = nestedChangesState(new URLSearchParams(location.search).get("state") ?? "");
const noop = () => undefined;

export function NestedRepositoryChangesFixture() {
  const [api] = useState(() => {
    const web = createWebAPIs();
    return { ...web, git: { ...web.git, ...fixtureGit(state, noop, (reason) => new GitPathUnavailableError(reason, reason)) } };
  });
  useLayoutEffect(() => {
    const { addProject } = useProjectsStore.getState();
    const { openNewSessionDraft } = useSessionUIStore.getState();
    useProjectsStore.setState({ addProject: async (path) => state.projectFails ? null : { id: "nested-project", path } });
    useSessionUIStore.setState({ openNewSessionDraft: noop });
    return () => { useProjectsStore.setState({ addProject }); useSessionUIStore.setState({ openNewSessionDraft }); };
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={api}>
          <div style={{ padding: 16 }}>
            <div data-testid={`${state.id}-frame`} style={{ width: state.width }} dir={state.rtl ? "rtl" : "ltr"}>
              <Tag id={state.id}>
                <NestedRepositoryChanges directory={directory} revision={1} renderSideBySide={false} wrapLines hideWhitespace={false} findKeyPrefix={findKeyPrefix}
                  findReveal={state.expanded && state.autoReveal ? { key: `${findKeyPrefix}${state.expanded}`, nonce: 1 } : null} />
              </Tag>
            </div>
            <Tagger apply={(root) => {
              const scope = root.querySelector(`[data-testid="${state.id}"]`);
              const labels = useI18nStore.getState().dictionary;
              for (const button of scope?.querySelectorAll("button") ?? []) {
                const path = button.getAttribute("title");
                if (path && button.hasAttribute("aria-expanded")) {
                  button.setAttribute("data-testid", `${state.id}-file-${path}`);
                  if (path === state.expanded && !state.autoReveal && !button.dataset.fixtureExpanded) {
                    button.dataset.fixtureExpanded = "true";
                    queueMicrotask(() => button.click());
                  }
                }
                else if (button.textContent?.trim() === labels["diffView.nestedRepository.openAsProject"]) button.setAttribute("data-testid", `${state.id}-open-project`);
                else if (button.textContent?.trim() === labels["diffView.actions.retry"]) button.setAttribute("data-testid", `${state.id}-retry`);
                else if (button.textContent?.trim() === labels["diffView.actions.renderAnyway"] && state.expanded) button.setAttribute("data-testid", `${state.id}-file-${state.expanded}-render-anyway`);
              }
            }} />
            <PortalsInFixture />
          </div>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
