import { useLayoutEffect } from "react";

import { WorkStatusPinnedSection } from "@/components/chat/work-status/WorkStatusPinnedSection";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { requestMessageFocus } from "@/lib/router/messageFocus";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { SyncProvider } from "@/sync/sync-context";
import { getSyncChildStores } from "@/sync/sync-refs";

import { fetchPinnedMessage, WORK_STATUS_PINNED_DIRECTORY, workStatusPinnedSectionStates } from "../../../src/ui/work-status-pinned-section.states";
import { Tagger } from "./tag";

opencodeClient.getSessionMessage = fetchPinnedMessage;

function seed() {
  const directorySessions = workStatusPinnedSectionStates.filter((state) => state.source === "directory").map((state) => state.session);
  const globalSessions = workStatusPinnedSectionStates.filter((state) => state.source === "global").map((state) => state.session);
  const parts = Object.assign({}, ...workStatusPinnedSectionStates.map((state) => state.parts));
  getSyncChildStores().ensureChild(WORK_STATUS_PINNED_DIRECTORY, { bootstrap: false }).setState({ session: directorySessions, part: parts });
  useGlobalSessionsStore.setState({ entityById: new Map(globalSessions.map((session) => [session.id, session])) });
  for (const state of workStatusPinnedSectionStates) {
    if (state.inFlight && state.props.sessionId) requestMessageFocus(state.props.sessionId, state.inFlight);
  }
}

function Seed() {
  useLayoutEffect(seed, []);
  return null;
}

const tagSections = (root: HTMLElement) => {
  for (const { id } of workStatusPinnedSectionStates) {
    const section = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    section?.setAttribute("data-testid", id);
    section?.querySelectorAll("button:not(.absolute)").forEach((button, index) => button.setAttribute("data-testid", `${id}-unpin-${index}`));
    section?.querySelectorAll("button.absolute").forEach((button, index) => {
      button.parentElement?.querySelector(".animate-spin")?.setAttribute("data-testid", `${id}-loader-${index}`);
    });
  }
};

export function WorkStatusPinnedSectionFixture() {
  return (
    <I18nProvider>
      <SyncProvider sdk={opencodeClient.getSdkClient()} directory={WORK_STATUS_PINNED_DIRECTORY}>
        <Seed />
        <Tagger apply={tagSections} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {workStatusPinnedSectionStates.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <WorkStatusPinnedSection {...props} />
            </div>
          ))}
        </div>
      </SyncProvider>
    </I18nProvider>
  );
}
