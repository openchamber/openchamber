import { useLayoutEffect, useState } from "react";
import { DndContext } from "@dnd-kit/core";
import { SortableContext } from "@dnd-kit/sortable";

import { SortableProjectItem } from "@/components/session/sidebar/projects/sortableItems";
import { opencodeClient } from "@/lib/opencode/client";

import { pickerOptions, projectMenuKeys, sortableItemsStates } from "../../../src/ui/sortable-items.states";
import type { SortableItemsState } from "../../../src/ui/sortable-items.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const noop = () => undefined;

function Item({ state }: { state: SortableItemsState }) {
  const { id, props: values, handlers, fileManager } = state;
  const [openKey, setOpenKey] = useState<string | null>(values.menuOpen ? `project:${values.id}` : null);
  return (
    <SortableProjectItem
      {...values}
      openSidebarMenuKey={openKey}
      setOpenSidebarMenuKey={setOpenKey}
      onToggle={noop}
      onNewSession={noop}
      onNewLead={handlers.newLead ? noop : undefined}
      onNewWorktreeSession={handlers.worktree ? noop : undefined}
      onManageWorktrees={handlers.manage ? noop : undefined}
      onManageSpaces={handlers.manage ? noop : undefined}
      onOpenSourceBoard={handlers.manage || handlers.sourceBoard ? noop : undefined}
      onNewFolder={handlers.newFolder ? noop : undefined}
      onOpenFolder={handlers.openFolder ? noop : undefined}
      fileManager={fileManager ?? "finder"}
      onRenameStart={handlers.rename ? noop : undefined}
      onArchiveAll={handlers.archiveAll ? noop : undefined}
      onClose={handlers.close ? noop : undefined}
      projectPickerOptions={handlers.picker ? pickerOptions : undefined}
      onProjectSelect={handlers.picker ? noop : undefined}
      statusIndicator={handlers.status ? <span data-testid={`${id}-status`} className="inline-block size-1.5 rounded-full bg-[var(--status-info)]" /> : null}
    >
      <div data-testid={`${id}-child`} className="flex h-7 items-center ps-4">
        <span className="typography-ui-label text-muted-foreground">Session row</span>
      </div>
    </SortableProjectItem>
  );
}

function AdoptMenus() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const adopt = () => {
      for (const child of [...document.body.children]) {
        if (child !== fixture && child.querySelector('[role="menu"]')) fixture.append(child);
      }
    };
    adopt();
    const observer = new MutationObserver(adopt);
    observer.observe(document.body, { childList: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

const tagAll = (root: HTMLElement) => {
  for (const state of sortableItemsStates) {
    const { id } = state;
    const item = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!item) continue;
    const set = (element: Element | null | undefined, testID: string) => element?.setAttribute("data-testid", testID);
    set(item, id);
    const header = item.querySelector("[data-sidebar-sticky-header]");
    set(header, `${id}-header`);
    const toggle = header?.querySelector("button[data-row-drag]") ?? header?.querySelector("button[aria-haspopup]");
    set(toggle, `${id}-toggle`);
    set(toggle?.querySelector("span.font-medium"), `${id}-label`);
    const buttons = [...(header?.querySelectorAll("button[aria-label]") ?? [])];
    const byLabel = (label: string) => buttons.find((button) => button.getAttribute("aria-label") === label);
    set(byLabel("New worktree"), `${id}-new-worktree`);
    set(byLabel("Project menu"), `${id}-menu-button`);
    set(byLabel("New draft session") ?? byLabel("New session"), `${id}-new-session`);
    const menuTrigger = byLabel("Project menu");
    if (menuTrigger?.getAttribute("aria-expanded") === "true") {
      const content = [...root.querySelectorAll('[role="menu"]')].find((menu) => !menu.closest("[data-testid$='-frame']"));
      const keys = projectMenuKeys(state);
      content?.querySelectorAll('[role="menuitem"]').forEach((entry, index) => {
        const key = keys[index];
        if (key) set(entry, `${id}-menu-${key}`);
      });
    }
    if (state.folderMissing) set(toggle?.querySelector("span[title][aria-label]"), `${id}-folder-missing`);
    if (state.handlers.picker && toggle?.getAttribute("aria-expanded") === "true") {
      const content = [...root.querySelectorAll('[role="menu"]')].find((menu) => !menu.closest("[data-testid$='-frame']"));
      content?.querySelectorAll('[role="menuitem"]').forEach((entry, index) => {
        const option = pickerOptions[index];
        if (option) set(entry, `${id}-option-${option.id}`);
      });
    }
  }
};

export function SortableItemsFixture() {
  const [ready, setReady] = useState(false);
  const stateID = new URLSearchParams(location.search).get("state");
  const states = stateID ? sortableItemsStates.filter(({ id }) => id === stateID) : sortableItemsStates;
  useLayoutEffect(() => {
    const original = opencodeClient.getDirectoryAvailability;
    opencodeClient.getDirectoryAvailability = async (directory) => {
      const state = sortableItemsStates.find(({ props }) => props.projectDirectory === directory);
      return state ? state.folderMissing ? "missing" : "available" : original.call(opencodeClient, directory);
    };
    setReady(true);
    return () => { opencodeClient.getDirectoryAvailability = original; };
  }, []);
  if (!ready) return null;
  return (
    <LogoProviders>
      <DndContext>
        <SortableContext items={states.map((state) => state.props.id)}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {states.map((state) => (
              <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} className="oc-workspace bg-sidebar ps-2.5 pe-2" style={{ width: state.width }}>
                <Item state={state} />
              </div>
            ))}
            <AdoptMenus />
            <Tagger apply={tagAll} />
          </div>
        </SortableContext>
      </DndContext>
    </LogoProviders>
  );
}
