import { useLayoutEffect, useState } from "react";

import { MagicPromptsSidebar } from "@/components/sections/magic-prompts/MagicPromptsSidebar";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/uk";
import { SettingsTargetAreaContext } from "@/lib/settings/machine-target";
import { useMagicPromptsStore } from "@/stores/useMagicPromptsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { defaultMagicPromptId, magicPromptGroups } from "../../../src/ui/magic-prompts-sidebar-items";
import {
  magicPromptsSidebarLocale,
  magicPromptsSidebarStates,
  unmatchedPromptSelection,
} from "../../../src/ui/magic-prompts-sidebar.states";
import { Tagger } from "./tag";

function tagSidebar(root: HTMLElement) {
  for (const { id } of magicPromptsSidebarStates) {
    const sidebar = root.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!sidebar) continue;
    sidebar.setAttribute("data-testid", id);
    const [header, scroll] = sidebar.children;
    header.setAttribute("data-testid", `${id}-header`);
    header.querySelector("h2")?.setAttribute("data-testid", `${id}-title`);
    header.querySelector("p")?.setAttribute("data-testid", `${id}-description`);
    const list = scroll.querySelector(".overlay-scrollbar-container");
    if (!list) continue;
    list.setAttribute("data-testid", `${id}-list`);
    magicPromptGroups.forEach((group, index) => {
      const section = list.children[index];
      section?.firstElementChild?.setAttribute("data-testid", `${id}-group-${group.id}`);
      const buttons = section?.querySelectorAll("button");
      group.items.forEach((item, at) => buttons?.[at]?.setAttribute("data-testid", `${id}-${item.id}`));
    });
  }
}

export function MagicPromptsSidebarFixture() {
  const [initialized, setInitialized] = useState(false);
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: magicPromptsSidebarLocale, dictionary: dict, loadingLocale: null });
    useProjectsStore.setState({ projects: [], activeProjectId: null });
    useUIStore.setState({ isMobile: false, settingsProjectPath: null });
    useSessionUIStore.setState({ currentSessionDirectory: null });
    const state = new URLSearchParams(location.search).get("state") ?? location.hash.slice(1);
    useMagicPromptsStore.getState().setSelectedPromptId(
      state === unmatchedPromptSelection.id ? unmatchedPromptSelection.props.selectedPromptId : defaultMagicPromptId,
    );
    setInitialized(true);
  }, []);
  if (!initialized) return null;

  return (
    <I18nProvider>
      <ThemeSystemProvider>
        <SettingsTargetAreaContext.Provider value="library">
          <div dir="ltr" style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {magicPromptsSidebarStates.map(({ id, width, height, direction, onItemSelect }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
                <MagicPromptsSidebar onItemSelect={onItemSelect ? () => undefined : undefined} />
              </div>
            ))}
            <Tagger apply={tagSidebar} />
          </div>
        </SettingsTargetAreaContext.Provider>
      </ThemeSystemProvider>
    </I18nProvider>
  );
}
