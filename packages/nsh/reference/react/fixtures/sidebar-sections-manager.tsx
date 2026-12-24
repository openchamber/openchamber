import { useLayoutEffect, useRef } from "react";

import { SidebarSectionsManager } from "@/components/session/sidebar/sections/SidebarSectionsManager";
import { useSidebarSectionsUiStore } from "@/components/session/sidebar/sections/sectionActions";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { useUIStore } from "@/stores/useUIStore";

import {
  SECTIONS_MANAGER_ID,
  sectionsFolders,
  sectionsProjects,
  sidebarSectionsManagerState,
} from "../../../src/ui/sidebar-sections-manager.states";
import { PortalsInFixture } from "./portals";

const ID = SECTIONS_MANAGER_ID;
const state = sidebarSectionsManagerState(new URLSearchParams(location.search).get("state"));

useSidebarSectionsUiStore.setState({ ...state.ui });
useSessionDisplayStore.setState({ ...state.display, sections: [...state.display.sections], pinLists: [...state.display.pinLists], hiddenSections: [...state.display.hiddenSections], hiddenPages: [...state.display.hiddenPages], pageOrder: [] });
useUIStore.setState({ sessionWorkEnabled: state.sessionWorkEnabled });
useProjectsStore.setState({ projects: sectionsProjects.map((project) => ({ id: project.id, path: project.path, label: project.label })) });
useSessionFoldersStore.setState({
  foldersMap: Object.fromEntries(
    Object.entries(sectionsFolders).map(([path, folders]) => [path, folders.map((folder) => ({ id: folder.id, name: folder.name, parentId: folder.parentId ?? null, sessionIds: [], createdAt: 0 }))]),
  ),
});

const tag = (element: Element | null | undefined, testID: string) => {
  if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
};

const visibleSections = () =>
  state.display.sections.filter((entry) => {
    if (entry.kind === "builtin" && entry.id === "pages" && !state.pages) return false;
    if (entry.kind === "builtin" && entry.id === "work" && !state.sessionWorkEnabled) return false;
    return true;
  });

const tagPanel = () => {
  const panel = document.querySelector<HTMLElement>('[role="dialog"]');
  if (!panel) return;
  tag(panel, ID);
  const lists = panel.querySelectorAll<HTMLElement>("div.flex.flex-col.gap-0\\.5");
  if (state.ui.draft === null && !state.ui.pagesListOpen) {
    const rows = lists[0] ? [...lists[0].children] : [];
    visibleSections().forEach((entry, index) => {
      const row = rows[index];
      if (!row) return;
      const id = `${ID}-section-${entry.id}`;
      tag(row, id);
      tag(row.querySelector("span"), `${id}-name`);
      tag(row.querySelector('[role="switch"]'), `${id}-show`);
      const chips = row.querySelectorAll("button[aria-pressed]");
      if (entry.kind === "builtin" && entry.id === "pinned" && state.sessionWorkEnabled) {
        tag(chips[0], `${id}-in-work`);
        tag(chips[1], `${id}-in-projects`);
      } else tag(chips[0], `${id}-in-projects`);
    });
    tag(panel.querySelector('[data-slot="dropdown-menu-trigger"]'), `${ID}-new`);
    const batchSize = panel.querySelector('input[inputmode="numeric"]');
    tag(batchSize?.parentElement, `${ID}-batch-size`);
    tag(batchSize, `${ID}-batch-size-field`);
    const pinRows = lists[1] ? [...lists[1].querySelectorAll(":scope > div")] : [];
    state.display.pinLists.forEach((list, index) => tag(pinRows[index], `${ID}-pin-list-${list.id}`));
  }
  if (state.ui.pagesListOpen) {
    const rows = lists[0] ? [...lists[0].children] : [];
    ["source-board", "scheduled", "archive", "stats", "integrations"].forEach((page, index) => {
      tag(rows[index], `${ID}-page-${page}`);
      tag(rows[index]?.querySelector('[role="switch"]'), `${ID}-page-${page}-show`);
    });
  }
  if (state.ui.draft) {
    tag(panel.querySelector("form > div span.font-medium"), `${ID}-editor-title`);
    tag(panel.querySelector("form input"), `${ID}-name`);
    const footer = panel.querySelector("form > div:last-child");
    tag(footer?.querySelector("span"), `${ID}-count`);
    const buttons = footer?.querySelectorAll("button");
    tag(buttons?.[0], `${ID}-cancel`);
    tag(buttons?.[1], `${ID}-submit`);
  }
};

function Fixture() {
  const anchor = useRef<HTMLDivElement | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    tagPanel();
    const observer = new MutationObserver(tagPanel);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return (
    <div dir={state.direction} style={{ display: "flex", width: 1280, height: 800 }}>
      <div ref={anchor} data-testid={`${state.id}-anchor`} style={{ width: 280, alignSelf: "stretch", borderInlineEnd: "1px solid var(--border)" }} />
      <button ref={trigger} type="button" hidden />
      <SidebarSectionsManager anchor={anchor} trigger={trigger} pages={state.pages} />
    </div>
  );
}

export function SidebarSectionsManagerFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Fixture />
        <PortalsInFixture />
      </TooltipProvider>
    </I18nProvider>
  );
}
