import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { MobileSessionsSheet } from "@/apps/MobileSessionsSheet";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api";
import { mobileSessionsStates, sheetProjects, sheetVariant, showSheetFooter } from "../../../src/ui/mobile-sessions-sheet.states";
import type { MobileSessionsState } from "../../../src/ui/mobile-sessions-sheet.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "https://sessions-fixture.invalid", fetch: () => new Promise<Response>(() => undefined) });
const noop = () => {};

function Sheet() {
  const { t } = useI18n();
  const [state, setState] = useState<MobileSessionsState>("sidebar");
  const [open, setOpen] = useState(true);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const select = (next: MobileSessionsState) => {
    useProjectsStore.setState({ projects: sheetProjects(next) });
    useSessionDisplayStore.setState({ projectSortOrder: "manual", sidebarGrouping: next === "time" ? "time" : "project" });
    void useI18nStore.getState().setLocale(next === "rtl" ? "ar" : "en");
    setOpen(next !== "closed");
    setState(next);
  };
  return <div className="flex w-fit flex-col gap-2 bg-background p-4">
    <div className="flex flex-wrap gap-1">
      {mobileSessionsStates.map((item) => <Button key={item} data-testid={`sheet-state-${item}`} variant="ghost" size="xs" onClick={() => select(item)}>{item}</Button>)}
    </div>
    <div ref={setContainer} data-testid="sheet-frame" style={{ width: state === "rtl" ? 300 : 390, height: 555 }}>
      {container ? <OverlayContainerContext.Provider value={container}>
        <MobileSessionsSheet open={open} onOpenChange={setOpen} variant={sheetVariant(state)} footer={showSheetFooter(state) ? {
          instanceLabel: state === "footer" ? "Fixture runtime" : null,
          onOpenInstances: noop, onOpenSettings: noop, onOpenScheduled: noop, onOpenArchive: noop, onOpenUsage: noop, onOpenSourceBoard: noop,
          onOpenOverview: state === "footer" ? noop : undefined, onOpenUpdate: state === "footer" ? noop : undefined,
        } : undefined} />
      </OverlayContainerContext.Provider> : null}
    </div>
    <Tagger apply={(root) => {
      const frame = root.querySelector('[data-testid="sheet-frame"]');
      const dialog = document.querySelector("#mobile-surface-root > section");
      const drawer = sheetVariant(state) === "drawer";
      dialog?.setAttribute("data-testid", "mobile-sessions-drawer");
      const sidebar = frame?.firstElementChild;
      sidebar?.setAttribute("data-testid", "mobile-sessions-sidebar");
      const scope = drawer ? dialog : sidebar;
      (drawer ? scope?.firstElementChild?.firstElementChild : scope?.firstElementChild)?.setAttribute("data-testid", "mobile-sessions-header");
      const labels = [
        ["close", t("mobile.surface.closeAria")], ["toggle-search", t("sessions.sidebar.header.actions.searchSessions")],
        ["display", t("sessions.sidebar.header.displayMode.label")], ["more", t("sessions.sidebar.header.actions.more")],
        ["add-project", t("sessions.sidebar.header.actions.addProject")], ["new-chat", t("mobile.sessions.newChat")],
        ["done", t("mobile.sessions.doneEditing")], ["settings", t("mobile.menu.settings")],
      ];
      for (const [id, label] of labels) scope?.querySelector(`button[aria-label="${CSS.escape(label)}"]`)?.setAttribute("data-testid", `mobile-sessions-${id}`);
      scope?.querySelector(`input[placeholder="${CSS.escape(t("mobile.sessions.search.placeholder"))}"]`)?.setAttribute("data-testid", "mobile-sessions-search-input");
      scope?.querySelector(".oc-sessions-footer")?.setAttribute("data-testid", "mobile-sessions-footer");
      scope?.querySelector(`button[aria-label="${CSS.escape(t("mobile.sessions.dragHandleAria", { label: "Alpha" }))}"]`)?.setAttribute("data-testid", "mobile-sessions-drag-fixture-a");
      const menuItems = [...document.querySelectorAll('[role="menuitem"]')];
      menuItems.find((entry) => entry.textContent?.trim() === t("mobile.sessions.editOrder"))?.setAttribute("data-testid", "mobile-sessions-reorder");
      menuItems.find((entry) => entry.textContent?.trim() === t("sessions.sidebar.header.actions.markAllRead"))?.setAttribute("data-testid", "mobile-sessions-mark-read");
    }} />
  </div>;
}

export function MobileSessionsSheetFixture() {
  const [apis] = useState(createWebAPIs);
  const [mounted, setMounted] = useState(false);
  useLayoutEffect(() => {
    const projects = useProjectsStore.getState();
    const display = useSessionDisplayStore.getState();
    const ui = useUIStore.getState();
    useProjectsStore.setState({ projects: sheetProjects("sidebar"), manualProjectOrder: ["fixture-a", "fixture-b"] });
    useSessionDisplayStore.setState({ projectSortOrder: "manual", sidebarGrouping: "project" });
    useUIStore.setState({ isMobile: true, sessionWorkEnabled: true });
    setMounted(true);
    return () => {
      useProjectsStore.setState(projects, true);
      useSessionDisplayStore.setState(display, true);
      useUIStore.setState(ui, true);
    };
  }, []);
  return mounted ? <RuntimeAPIContext.Provider value={apis}><I18nProvider><SyncProvider sdk={sdk} directory="/fixture/alpha">
    <Sheet />
  </SyncProvider></I18nProvider></RuntimeAPIContext.Provider> : null;
}
