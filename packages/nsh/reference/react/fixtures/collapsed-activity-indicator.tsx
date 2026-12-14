import { useState } from "react";

import { CollapsedActivityIndicator, CollapsedSessionActivityIndicator } from "@/components/session/sidebar/sessions/collapsedActivityIndicator";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { applyGlobalBlockingRequestEvents } from "@/sync/global-blocking-requests";
import { replaceGlobalSessionStatusById } from "@/sync/global-session-status";

import {
  COLLAPSED_ACTIVITY_DIRECTORY,
  collapsedActivityIndicatorStates,
  collapsedSessionActivityStates,
} from "../../../src/ui/collapsed-activity-indicator.states";
import { Tag } from "./tag";

const record = (id: string, idle?: number): Session => {
  const session: Session = {
    id,
    title: id,
    directory: COLLAPSED_ACTIVITY_DIRECTORY,
    projectID: "project",
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: idle ?? 1 },
  };
  if (idle !== undefined) session.time.idle = idle;
  return session;
};

function seedSessionActivity() {
  const busy = new Map(collapsedSessionActivityStates
    .filter((state) => state.seed === "busy")
    .map((state) => [state.seedSessionId, { status: { type: "busy" as const }, directory: COLLAPSED_ACTIVITY_DIRECTORY }]));
  replaceGlobalSessionStatusById(busy);
  const unread = collapsedSessionActivityStates.filter((state) => state.seed === "unread").map((state) => state.seedSessionId);
  useGlobalSessionsStore.getState().applySnapshot(unread.map((id) => record(id)), []);
  for (const id of unread) useGlobalSessionsStore.getState().upsertSession(record(id, 3));
  for (const state of collapsedSessionActivityStates) {
    if (state.seed === "permission") {
      applyGlobalBlockingRequestEvents(COLLAPSED_ACTIVITY_DIRECTORY, [{
        type: "permission.asked",
        properties: { id: `p-${state.id}`, sessionID: state.seedSessionId, action: "bash", resources: [] },
      }]);
    }
    if (state.seed === "form") {
      applyGlobalBlockingRequestEvents(COLLAPSED_ACTIVITY_DIRECTORY, [{
        type: "form.created",
        properties: { form: { id: `q-${state.id}`, sessionID: state.seedSessionId, title: "Pick", fields: [{ key: "answer", type: "boolean" }] } },
      }]);
    }
  }
  return true;
}

export function CollapsedActivityIndicatorFixture() {
  useState(seedSessionActivity);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {collapsedActivityIndicatorStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} className="flex items-center" style={{ width: state.width }}>
              <Tag id={state.id}>
                <CollapsedActivityIndicator state={state.state} />
              </Tag>
            </div>
          ))}
          {collapsedSessionActivityStates.map((state) => (
            <div key={state.id} data-testid={`${state.id}-frame`} className="flex items-center" style={{ width: 120 }}>
              <Tag id={state.id}>
                <CollapsedSessionActivityIndicator nodes={state.nodes} blockingSessionIds={state.blockingSessionIds} />
              </Tag>
            </div>
          ))}
          <div data-testid="collapsed-activity-indicator-none-frame" className="flex items-center" style={{ width: 120 }}>
            <Tag id="collapsed-activity-indicator-none">
              <CollapsedSessionActivityIndicator nodes={[]} />
            </Tag>
          </div>
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
