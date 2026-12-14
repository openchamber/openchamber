import { useLayoutEffect, useRef, useState } from "react";

import { Icon } from "@/components/icon/Icon";
import { TerminalTabsSheet } from "@/components/terminal/TerminalTabsSheet";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as uk } from "@/lib/i18n/messages/uk";

import { terminalTabsSheetStates } from "../../../src/ui/terminal-tabs-sheet.states";
import type { TerminalTabsSheetState } from "../../../src/ui/terminal-tabs-sheet.states";
import { Tag } from "./tag";

function SheetFrame({ state }: { state: TerminalTabsSheetState }) {
  const { id, width, direction, props } = state;
  const [activeId, setActiveId] = useState(props.activeId);
  const [tabs, setTabs] = useState(props.tabs);
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (state.defaultOpen) frame.current?.querySelector("button")?.click();
  }, [state.defaultOpen]);

  return (
    <div ref={frame} dir={direction} data-testid={`${id}-frame`} data-tab-count={tabs.length} style={{ width, display: "flex", alignItems: "center" }}>
      <Tag id={id}>
        <TerminalTabsSheet
          tabs={tabs.map((tab) => ({ ...tab, icon: <Icon name={tab.icon} className="size-4" /> }))}
          activeId={activeId}
          onSelect={setActiveId}
          onClose={(tabId) => setTabs((current) => current.filter((tab) => tab.id !== tabId))}
          onRename={() => undefined}
          onCreate={() => undefined}
        />
      </Tag>
    </div>
  );
}

function tagSheet(root: HTMLDivElement) {
  const tag = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

  for (const { id } of terminalTabsSheetStates) {
    const trigger = root.querySelector(`[data-testid="${id}"]`);
    tag(trigger?.querySelector(".tabular-nums"), `${id}-count`);
  }
  const portal = root.querySelector("#mobile-overlay-root");
  const overlay = portal?.querySelector('[role="dialog"]');
  const sheet = overlay?.firstElementChild;
  if (!sheet) return;
  const [header, content, footer] = sheet.children;
  tag(overlay, "panel-overlay");
  tag(sheet, "panel-sheet");
  tag(header, "panel-header");
  tag(header.querySelector("h2"), "panel-title");
  tag(header.querySelector("button"), "panel-close");
  tag(content, "panel-content");
  tag(footer, "panel-footer");

  const state = terminalTabsSheetStates.find(({ id }) =>
    root.querySelector(`[data-testid="${id}-frame"]:not([data-tab-count="0"]) [data-testid="${id}"][aria-expanded="true"]`)
  );
  if (!state) return;
  portal?.setAttribute("dir", state.direction);
  tag(footer.querySelector("button"), `${state.id}-create`);
  const byLabel = new Map(state.props.tabs.map((tab) => [tab.label, tab]));
  for (const select of content.querySelectorAll("button:first-child")) {
    const tab = byLabel.get(select.textContent ?? "");
    if (!tab) continue;
    const row = select.parentElement;
    tag(row, `${state.id}-row-${tab.id}`);
    tag(select, `${state.id}-select-${tab.id}`);
    if (tab.renamable) tag(select.nextElementSibling, `${state.id}-rename-${tab.id}`);
    tag(row?.lastElementChild, `${state.id}-close-${tab.id}`);
  }
}

export function TerminalTabsSheetFixture() {
  const root = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: "uk", dictionary: uk });
    const element = root.current;
    if (!element) return;
    const observer = new MutationObserver(() => tagSheet(element));
    observer.observe(element, { childList: true, subtree: true, characterData: true });
    setReady(true);
    return () => observer.disconnect();
  }, []);

  return (
    <I18nProvider>
      <div ref={root} style={{ width: "100vw", minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {ready ? terminalTabsSheetStates.map((state) => <SheetFrame key={state.id} state={state} />) : null}
        <div id="mobile-overlay-root" style={{ display: "contents" }} />
      </div>
    </I18nProvider>
  );
}
