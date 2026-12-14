import * as React from "react";

import { SubagentStatusRow } from "@/components/chat/work-status/SubagentStatusRow";
import { PauseClock } from "@/components/ui/pause-clock";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { ChildStoreManager } from "@/sync/child-store";
import { useSessionActivityTimingStore } from "@/sync/session-activity-timing";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { setSessionReadDirectoryResolver } from "@/sync/session-read-directory";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";
import type { State } from "@/sync/types";

import {
  SUBAGENT_FIXTURE_DIRECTORY,
  SUBAGENT_FIXTURE_LOCALE,
  SUBAGENT_FIXTURE_READ_DIRECTORY,
  subagentFixtureLive,
  subagentStatusRowStates,
  type SubagentStatusRowFixtureState,
} from "../../../src/ui/subagent-status-row.states";
function tagRows(root: HTMLElement) {
  for (const state of subagentStatusRowStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const element = frame?.firstElementChild;
    if (!element) continue;
    element.setAttribute("data-testid", state.id);
    element.querySelector("svg")?.setAttribute("data-testid", `${state.id}-icon-${state.look.icon}`);
    element.querySelector('span[id][dir="auto"]')?.firstElementChild?.setAttribute("data-testid", `${state.id}-title`);
    element.querySelector("span.oc-ui-start-align.block")?.setAttribute("data-testid", `${state.id}-activity`);
    const identity = element.querySelector("span.oc-ui-start-align.whitespace-nowrap");
    if (state.row.agent) identity?.firstElementChild?.setAttribute("data-testid", `${state.id}-agent`);
    if (state.row.modelName) identity?.lastElementChild?.setAttribute("data-testid", `${state.id}-model`);
    element.querySelector('span.tabular-nums[dir="auto"]')?.setAttribute("data-testid", `${state.id}-elapsed`);
    if (state.row.blocked || state.row.asked) {
      element.querySelector('span.tabular-nums > span[dir="auto"]')?.setAttribute("data-testid", `${state.id}-status`);
    }
    element.querySelector("span[title]")?.setAttribute("data-testid", `${state.id}-timer`);
    for (const span of element.querySelectorAll('span[dir="ltr"]')) {
      const text = span.textContent ?? "";
      if (span.hasAttribute("aria-label")) span.setAttribute("data-testid", `${state.id}-context`);
      else if (text === state.tokensText) span.setAttribute("data-testid", `${state.id}-tokens`);
      else if (text.startsWith("$")) span.setAttribute("data-testid", `${state.id}-cost`);
    }
    const tooltipId = element.getAttribute("aria-describedby");
    const tooltip = tooltipId ? document.getElementById(tooltipId) : null;
    for (const span of tooltip?.firstElementChild?.children ?? []) {
      span.setAttribute("data-testid", `${state.id}-tooltip-${span.hasAttribute("dir") ? "report" : "identity"}`);
    }
  }
}

function TagRows() {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const update = () => tagRows(root);
    const observer = new MutationObserver(update);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby"] });
    update();
    return () => observer.disconnect();
  }, []);
  return null;
}

function FixtureRow({ state }: { state: SubagentStatusRowFixtureState }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = React.useState(state.expanded);
  const title = state.row.child.title.trim() || t("chat.workStatus.subagent.untitled");
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <SubagentStatusRow
        row={state.row}
        directory={SUBAGENT_FIXTURE_DIRECTORY}
        ariaLabel={t("chat.workStatus.action.openSubagent", { name: title })}
        expanded={expanded}
        onClick={state.clickable ? () => setExpanded((value) => value === undefined ? value : !value) : undefined}
        showActivity={state.showActivity}
      />
    </div>
  );
}

function SeededRows() {
  const [runtime] = React.useState(() => {
    const childStores = new ChildStoreManager({ seedsSessions: () => false });
    const runtimeKey = "reference:subagent-status-row";
    return {
      childStores,
      runtimeKey,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => SUBAGENT_FIXTURE_DIRECTORY, subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  const [ready, setReady] = React.useState(false);

  React.useLayoutEffect(() => {
    type LiveState = Pick<State, "message" | "part" | "session_status">;
    const home: LiveState = { message: {}, part: {}, session_status: {} };
    const moved: LiveState = { message: {}, part: {}, session_status: {} };
    const starts = new Map<string, number>();
    const movedIds = new Set<string>();
    const now = Date.now();
    for (const state of subagentStatusRowStates) {
      const child = state.row.child;
      const live = subagentFixtureLive(state, now);
      const isMoved = child.directory !== SUBAGENT_FIXTURE_DIRECTORY;
      if (isMoved) movedIds.add(child.id);
      const target = isMoved ? moved : home;
      target.message[child.id] = live.messages;
      target.part[live.id] = live.parts;
      if (state.live === "retry") target.session_status[child.id] = { type: "retry", attempt: 2, message: "Rate limited", next: 0 };
      if (live.startedAt !== undefined) starts.set(child.id, live.startedAt);
    }
    runtime.childStores.ensureChild(SUBAGENT_FIXTURE_DIRECTORY, { bootstrap: false }).setState({ ...home, status: "complete" });
    runtime.childStores.ensureChild(SUBAGENT_FIXTURE_READ_DIRECTORY, { bootstrap: false }).setState({ ...moved, status: "complete" });
    const previous = useSessionActivityTimingStore.getState().startedAt;
    useSessionActivityTimingStore.setState({ startedAt: starts });
    setSessionReadDirectoryResolver((id, directory) => movedIds.has(id) ? SUBAGENT_FIXTURE_READ_DIRECTORY : directory);
    setReady(true);
    return () => {
      useSessionActivityTimingStore.setState({ startedAt: previous });
      setSessionReadDirectoryResolver((_id, directory) => directory);
    };
  }, [runtime]);

  React.useEffect(() => () => runtime.messageLoader.dispose(), [runtime]);

  return ready ? (
    <SyncRuntimeContext.Provider value={runtime}>
      <TagRows />
      <PauseClock paused={new URLSearchParams(location.search).get("liveClock") !== "true"}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: 16 }}>
          {subagentStatusRowStates.map((state) => <FixtureRow state={state} key={state.id} />)}
        </div>
      </PauseClock>
    </SyncRuntimeContext.Provider>
  ) : null;
}

function LocalizedRows() {
  const { locale } = useI18n();
  const requestedLocale = new URLSearchParams(location.search).get("locale") === "en" ? "en" : SUBAGENT_FIXTURE_LOCALE;
  React.useEffect(() => {
    void useI18nStore.getState().setLocale(requestedLocale);
  }, [requestedLocale]);
  return locale === requestedLocale ? <SeededRows /> : null;
}

export function SubagentStatusRowFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <LocalizedRows />
      </TooltipProvider>
    </I18nProvider>
  );
}
