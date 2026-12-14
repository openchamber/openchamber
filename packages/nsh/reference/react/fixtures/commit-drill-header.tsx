import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useLayoutEffect, useState } from "react";

import { CommitDrillHeader } from "@/components/views/git/CommitDrillHeader";
import { I18nProvider, formatMessage, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";

import { commitDrillHeaderActions, commitDrillHeaderLocale, commitDrillHeaderStates } from "../../../src/ui/commit-drill-header.states";
import { PortalsInFixture } from "./portals";

const menuKeys = {
  "copy-sha": "gitView.history.copySha",
  checkout: "gitView.history.actions.checkout",
  "create-branch": "gitView.history.actions.createBranch",
  "cherry-pick": "gitView.history.actions.cherryPick",
  revert: "gitView.history.actions.revert",
  reset: "gitView.history.actions.reset",
  "reset-soft": "gitView.history.actions.resetSoft",
  "reset-mixed": "gitView.history.actions.resetMixed",
  "reset-hard": "gitView.history.actions.resetHard",
} as const;

function tag(element: Element | null | undefined, id: string) {
  element?.setAttribute("data-testid", id);
}

function related(trigger: Element | null | undefined, attribute: "aria-controls" | "aria-describedby") {
  const id = trigger?.getAttribute(attribute);
  return id ? document.getElementById(id) : null;
}

function tagMenu(popup: Element | null, id: string) {
  if (!popup) return;
  for (const [part, key] of Object.entries(menuKeys)) {
    const item = [...popup.querySelectorAll('[role="menuitem"]')].find(
      (row) => row.textContent?.trim() === formatMessage(french, key),
    );
    tag(item, `${id}-${part}`);
    if (part === "reset" && item) tagMenu(related(item, "aria-controls"), `${id}-sub`);
  }
}

function tagHeaders() {
  for (const { id } of commitDrillHeaderStates) {
    const header = document.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    const back = header?.querySelector("button[aria-label]");
    const copy = header?.querySelector("button[title]");
    const more = header?.querySelector('[data-slot="dropdown-menu-trigger"]');
    tag(header, id);
    tag(back, `${id}-back`);
    tag(copy, `${id}-copy`);
    tag(copy?.querySelector("svg"), `${id}-copy-icon`);
    const meta = copy?.parentElement;
    if (meta?.children.length === 3) {
      tag(meta.children[0], `${id}-author`);
      tag(meta.children[1], `${id}-separator`);
    }
    tag(more, `${id}-actions-trigger`);
    tag(related(back, "aria-describedby"), `${id}-back-tooltip`);
    tag(related(more?.parentElement, "aria-describedby"), `${id}-actions-tooltip`);
    const menu = related(more, "aria-controls");
    tag(menu, `${id}-actions-menu`);
    tagMenu(menu, `${id}-actions-menu`);
  }
}

function HeaderTags() {
  useLayoutEffect(() => {
    const observer = new MutationObserver(tagHeaders);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ["aria-controls", "aria-describedby"],
    });
    tagHeaders();
    return () => observer.disconnect();
  }, []);
  return null;
}

function HeaderFrame({ state }: { state: typeof commitDrillHeaderStates[number] }) {
  const { id, width, direction, props } = state;
  const [focusOnMount, setFocusOnMount] = useState(props.focusOnMount);
  const actions = commitDrillHeaderActions(state, <></>, () => undefined);
  return (
    <DirectionProvider direction={direction}>
      <div dir={direction} data-testid={`${id}-frame`} style={{ width }}>
        <CommitDrillHeader
          {...props}
          actions={actions}
          focusOnMount={focusOnMount}
          onFocused={() => setFocusOnMount(false)}
          onBack={() => undefined}
          onCopyHash={() => undefined}
        />
      </div>
    </DirectionProvider>
  );
}

export function CommitDrillHeaderFixture() {
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: commitDrillHeaderLocale, dictionary: french });
  }, []);
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {commitDrillHeaderStates.map((state) => <HeaderFrame key={state.id} state={state} />)}
        <HeaderTags />
        <PortalsInFixture />
      </div>
    </I18nProvider>
  );
}
