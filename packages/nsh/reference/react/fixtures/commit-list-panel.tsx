import { useLayoutEffect, useRef, useState } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { CommitActionsDropdown, CommitListPanel } from "@/components/views/git/CommitListPanel";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { commitActions, dropdownStates, headCommit, panelHeight, panelRows } from "../../../src/ui/commit-list-panel.states";
import { Tag } from "./tag";

const noAction = () => undefined;

function tag(element: Element | null | undefined, id: string) {
  element?.setAttribute("data-testid", id);
}

function PanelFrame({ state }: { state: (typeof panelRows)[number][number] }) {
  const { id, width, direction, props } = state;
  const frame = useRef<HTMLDivElement>(null);
  const { t } = useI18n();
  const [selectedHash, select] = useState(props.selectedHash);
  const [focusSelected, setFocusSelected] = useState(props.focusSelected ?? false);
  useLayoutEffect(() => {
    const root = frame.current;
    if (!root) return;
    const markParts = () => {
      tag(root.querySelector("input"), `${id}-search`);
      for (const button of root.querySelectorAll("button")) {
        if (button.getAttribute("aria-label") === t("gitView.history.actions.cancelButton")) tag(button, `${id}-clear`);
        if (button.textContent === t("diffView.actions.retry")) tag(button, `${id}-retry`);
        if (button.textContent === t(props.loading ? "gitView.history.loadingMore" : "gitView.history.loadMore")) tag(button, `${id}-more`);
        const message = button.querySelector("[dir=auto]");
        if (!message) continue;
        const details = message.nextElementSibling;
        const shortHash = details?.lastElementChild?.textContent?.slice(2);
        const entry = props.commits.find(({ hash }) => hash.slice(0, 7) === shortHash);
        if (!entry) continue;
        const row = `${id}-row-${entry.hash}`;
        tag(button, row);
        tag(message, `${row}-message`);
        tag(details?.firstElementChild, `${row}-metadata`);
        tag(details?.lastElementChild, `${row}-sha`);
        for (const [index, ref] of [...(message.previousElementSibling?.children ?? [])].entries()) tag(ref, `${row}-ref-${index}`);
      }
      tag(root.querySelector("li > [data-slot=tooltip-trigger]"), `${id}-divider`);
      const empty = root.querySelector("input") && root.querySelector(".typography-meta.text-center");
      tag(empty || null, `${id}-empty`);
      const error = root.querySelector("p.font-semibold");
      tag(error, `${id}-error-title`);
      tag(error?.nextElementSibling, `${id}-error-detail`);
    };
    markParts();
    const observer = new MutationObserver(markParts);
    observer.observe(root, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, [id, props.commits, props.loading, t]);
  return (
    <div ref={frame} data-testid={`${id}-frame`} dir={direction ?? "ltr"} style={{ width, height: panelHeight }}>
      <Tag id={id}>
        <CommitListPanel
          {...props}
          selectedHash={selectedHash}
          focusSelected={focusSelected}
          actions={{ ...commitActions("full", noAction), dialogs: <></> }}
          onSelectCommit={(entry) => select(entry.hash)}
          onRefresh={noAction}
          onLoadMore={noAction}
          onFocused={() => setFocusSelected(false)}
        />
      </Tag>
    </div>
  );
}

function Matrix() {
  const { t } = useI18n();
  const menuOwner = useRef<string | null>(null);
  const tooltipOwner = useRef<string | null>(null);
  useLayoutEffect(() => {
    const old = useUIStore.getState().timeFormatPreference;
    useUIStore.setState({ timeFormatPreference: "24h" });
    return () => useUIStore.setState({ timeFormatPreference: old });
  }, []);

  useLayoutEffect(() => {
    const suffixes = new Map([
      [t("gitView.history.copySha"), "copy"],
      [t("gitView.history.actions.checkout"), "checkout"],
      [t("gitView.history.actions.createBranch"), "openCreateBranch"],
      [t("gitView.history.actions.cherryPick"), "cherryPick"],
      [t("gitView.history.actions.revert"), "revert"],
      [t("gitView.history.actions.reset"), "reset"],
      [t("gitView.history.actions.resetSoft"), "reset-soft"],
      [t("gitView.history.actions.resetMixed"), "reset-mixed"],
      [t("gitView.history.actions.resetHard"), "reset-hard"],
    ]);
    const fixture = document.getElementById("fixture");
    const markOverlays = () => {
      const menu = menuOwner.current;
      if (menu) {
        for (const item of document.querySelectorAll("[data-slot^=dropdown-menu-][role=menu] [role=menuitem]")) {
          const suffix = suffixes.get(item.textContent?.trim() ?? "");
          if (suffix && !item.hasAttribute("data-testid")) tag(item, `${menu}-${suffix}`);
        }
      }
      const tooltip = tooltipOwner.current;
      if (tooltip) {
        for (const bubble of document.querySelectorAll("[data-slot=tooltip-content]:not([data-testid])")) tag(bubble, `${tooltip}-tooltip`);
      }
      if (fixture) {
        for (const portal of document.body.children) {
          if (portal !== fixture && portal.querySelector("[data-testid^='commit-list-panel-']")) fixture.append(portal);
        }
      }
    };
    markOverlays();
    const observer = new MutationObserver(markOverlays);
    observer.observe(document.body, { subtree: true, childList: true });
    return () => observer.disconnect();
  }, [t]);

  const remember = (target: EventTarget, kind: "menu" | "tooltip") => {
    if (!(target instanceof Element)) return;
    const trigger = kind === "menu" ? target.closest("button") : target.closest("[data-slot=tooltip-trigger]");
    if (!trigger?.closest("[data-testid$=-frame]")) return;
    const id = (trigger.matches("[data-testid]") ? trigger : trigger.querySelector("button"))?.getAttribute("data-testid");
    if (id) (kind === "menu" ? menuOwner : tooltipOwner).current = id;
  };

  return (
    <div
      style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}
      onPointerOverCapture={(event) => remember(event.target, "tooltip")}
      onFocusCapture={(event) => remember(event.target, "tooltip")}
      onPointerDownCapture={(event) => remember(event.target, "menu")}
      onContextMenuCapture={(event) => remember(event.target, "menu")}
      onKeyDownCapture={(event) => remember(event.target, "menu")}
    >
      {panelRows.map((row) => (
        <div key={row[0].id} style={{ display: "flex", gap: 12 }}>
          {row.map((state) => <PanelFrame key={state.id} state={state} />)}
        </div>
      ))}
      <div style={{ display: "flex", gap: 12 }}>
        {dropdownStates.map(({ id, actions }) => (
          <div key={id} data-testid={`${id}-frame`} style={{ width: 240, display: "flex", justifyContent: "flex-end" }}>
            <CommitActionsDropdown entry={headCommit} actions={{ ...commitActions(actions, noAction), dialogs: <></> }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function CommitActionsDropdownFixture() {
  useLayoutEffect(() => {
    for (const { id } of dropdownStates) {
      const frame = document.querySelector(`[data-testid="${id}-frame"]`);
      tag(frame?.querySelector("button"), id);
    }
  }, []);
  return <I18nProvider><TooltipProvider delayDuration={300}><Matrix /></TooltipProvider></I18nProvider>;
}
