import { useState } from "react";

import { MobileRepositoryListEnd, MobileRepositoryRow } from "@/apps/MobileRepositoryRows";
import { I18nProvider } from "@/lib/i18n";

import { mobileRepositoryListEndStates, mobileRepositoryRowStates } from "../../../src/ui/mobile-repository-rows.states";
import type { MobileRepositoryListEndState } from "../../../src/ui/mobile-repository-rows.states";
import { Tagger } from "./tag";

const tag = (element: Element | null | undefined, testID: string) => {
  if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
};

const baseName = (directory: string) => directory.split("/").filter(Boolean).pop() ?? directory;

const tagAll = (root: HTMLElement) => {
  for (const state of mobileRepositoryRowStates) {
    const row = root.querySelector(`[data-testid="${state.id}-frame"] button`);
    if (!row) continue;
    tag(row, state.id);
    const spans = row.querySelectorAll(":scope > span");
    tag(spans[0], `${state.id}-name`);
    if (state.repository.branch) tag(row.querySelector(`:scope > span[dir="ltr"]:nth-of-type(2)`), `${state.id}-branch`);
    tag(row.querySelector(':scope > span[dir="auto"]'), `${state.id}-sync`);
    tag(spans[spans.length - 1], state.repository.files.length > 0 ? `${state.id}-count` : `${state.id}-no-changes`);
  }
  for (const state of mobileRepositoryListEndStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    if (!frame) continue;
    frame.querySelectorAll("[data-repository-row]").forEach((row) => {
      const id = `${state.id}-${baseName(row.getAttribute("data-repository-row") ?? "")}`;
      tag(row, id);
      if (row.tagName === "DIV") tag(row.querySelector("button"), `${id}-retry`);
      else {
        const branch = row.querySelector(':scope > span[dir="ltr"]:nth-of-type(2)');
        tag(branch, `${id}-branch`);
        tag(row.querySelector(':scope > span[dir="auto"]'), `${id}-sync`);
      }
    });
    const clean = frame.querySelector("[data-clean-repositories]");
    tag(clean, `${state.id}-clean`);
    tag(clean?.querySelector(":scope > button"), `${state.id}-clean-toggle`);
    tag(frame.querySelector("[data-repository-search-incomplete]"), `${state.id}-incomplete`);
    const failed = frame.querySelector("[data-repository-search-failed]");
    tag(failed, `${state.id}-search-failed`);
    tag(failed?.querySelector("button"), `${state.id}-retry-discovery`);
  }
};

function ListEnd({ state }: { state: MobileRepositoryListEndState }) {
  const [expanded, setExpanded] = useState(state.cleanExpanded);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <MobileRepositoryListEnd
        clean={state.clean}
        unread={state.unread}
        incomplete={state.incomplete}
        discoveryFailed={state.discoveryFailed}
        followsOthers={state.followsOthers}
        activeDirectory={state.activeDirectory}
        cleanExpanded={expanded}
        onToggleClean={() => setExpanded((value) => !value)}
        onActivate={() => undefined}
        onRetry={() => undefined}
        onRetryDiscovery={() => undefined}
      />
    </div>
  );
}

export function MobileRepositoryRowFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {mobileRepositoryRowStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <MobileRepositoryRow repository={state.repository} shownCount={state.shownCount} active={state.active} onActivate={() => undefined} />
          </div>
        ))}
        {mobileRepositoryListEndStates.map((state) => (
          <ListEnd key={state.id} state={state} />
        ))}
        <Tagger apply={tagAll} />
      </div>
    </I18nProvider>
  );
}
