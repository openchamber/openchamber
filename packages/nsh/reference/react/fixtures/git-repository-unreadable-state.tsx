import { useLayoutEffect, useRef, useState } from "react";
import { GitRepositoryUnreadableState } from "@/components/views/git/GitRepositoryUnreadableState";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";
import { useGitStore } from "@/stores/useGitStore";

import { createWebAPIs } from "../../../../web/src/api/index";
import {
  gitRepositoryUnreadableStateLayout,
  gitRepositoryUnreadableStateLocale,
  gitRepositoryUnreadableStateStates,
} from "../../../src/ui/git-repository-unreadable-state.states";

const parts = [
  ["icon", ":scope > svg"],
  ["title", ":scope > p:first-of-type"],
  ["description", ":scope > p:last-of-type"],
  ["diagnostic-frame", ".overlay-scrollbar-wrapper"],
  ["diagnostic", ".overlay-scrollbar-target"],
  ["retry", "button"],
] as const;

export function GitRepositoryUnreadableStateFixture() {
  const [apis] = useState(createWebAPIs);
  const root = useRef<HTMLDivElement>(null);
  const { width, height, padding, gap } = gitRepositoryUnreadableStateLayout;

  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    const { recheckRepository } = useGitStore.getState();
    useI18nStore.setState({ locale: gitRepositoryUnreadableStateLocale, dictionary: dict });
    useGitStore.setState({ recheckRepository: () => new Promise<boolean>(() => {}) });

    for (const { id, retrying } of gitRepositoryUnreadableStateStates) {
      const state = root.current?.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
      state?.setAttribute("data-testid", id);
      for (const [part, selector] of parts) {
        state?.querySelector(selector)?.setAttribute("data-testid", `${id}-${part}`);
      }
      if (retrying) state?.querySelector("button")?.click();
    }

    return () => {
      useGitStore.setState({ recheckRepository });
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  return (
    <I18nProvider>
      <RuntimeAPIContext.Provider value={apis}>
        <div ref={root} className="bg-background text-foreground"
          style={{ width, padding, gap, display: "flex", flexWrap: "wrap", alignItems: "flex-start" }}>
          {gitRepositoryUnreadableStateStates.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
              <GitRepositoryUnreadableState {...props} />
            </div>
          ))}
        </div>
      </RuntimeAPIContext.Provider>
    </I18nProvider>
  );
}
