import * as React from "react";
import { OpenCode } from "@opencode/client";

import { WorkStatusTelemetrySection } from "@/components/chat/work-status/WorkStatusTelemetrySection";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import type { Message, Part } from "@/lib/opencode/model";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";
import { useSyncRuntime } from "@/sync/sync-runtime-context";

import {
  TELEMETRY_DIRECTORY,
  TELEMETRY_LIVE_ID,
  TELEMETRY_LIVE_SESSION,
  telemetryCorrectedReply,
  telemetryLiveReply,
  telemetryLiveUser,
  telemetryRowKeys,
  telemetryTransitions,
  workStatusTelemetrySectionStates,
} from "../../../src/ui/work-status-telemetry-section.states";
import type { TelemetryPartRecord, TelemetryRecord, TelemetryTransition } from "../../../src/ui/work-status-telemetry-section.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const sdk = OpenCode.make({
  baseUrl: "http://telemetry.fixture",
  fetch: () => new Promise<Response>(() => undefined),
});

const toMessage = (sessionID: string, record: TelemetryRecord): Message =>
  record.role === "user"
    ? { id: record.id, sessionID, role: "user", time: { created: record.created } }
    : {
      id: record.id, sessionID, role: "assistant", agent: "build", providerID: "test", modelID: "test",
      time: { created: record.created, completed: record.completed, firstToken: record.firstToken },
      cost: record.cost, tokens: record.tokens,
    };

const toPart = (sessionID: string, messageID: string, part: TelemetryPartRecord): Part => {
  if (part.type === "tool") {
    return {
      id: part.id, sessionID, messageID, type: "tool", callID: part.id, tool: part.tool,
      state: { status: "completed", input: {}, output: "", time: { start: part.start, end: part.end } },
    };
  }
  return { id: part.id, sessionID, messageID, type: part.type, text: part.text, time: { start: part.start, end: part.end } };
};

function SeedSyncStore() {
  const { childStores } = useSyncRuntime();
  React.useLayoutEffect(() => {
    const store = childStores.ensureChild(TELEMETRY_DIRECTORY, { bootstrap: false });
    const message: Record<string, Message[]> = {};
    const part: Record<string, Part[]> = {};
    const status: Record<string, { type: "idle" } | { type: "busy" }> = {};
    for (const state of workStatusTelemetrySectionStates) {
      const sessionID = state.sessionId;
      if (!sessionID) continue;
      message[sessionID] = state.records.map((record) => toMessage(sessionID, record));
      for (const record of state.records) {
        if (record.role === "assistant") part[record.id] = record.parts.map((item) => toPart(sessionID, record.id, item));
      }
      if (state.status === "idle" || state.status === "busy") status[sessionID] = { type: state.status };
    }
    const sessionStatusInvalidated: Record<string, true> = {};
    for (const state of workStatusTelemetrySectionStates) {
      if (state.status === "unknown" && state.sessionId) sessionStatusInvalidated[state.sessionId] = true;
    }
    store.setState({ message, part, session_status: status, sessionStatusReady: true, sessionStatusInvalidated });
  }, [childStores]);
  return null;
}

const tagRows = (root: HTMLElement) => {
  for (const state of workStatusTelemetrySectionStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    if (!frame) continue;
    frame.querySelector("section[data-work-status-section]")?.setAttribute("data-testid", state.id);
    frame.querySelector("[data-work-status-heading] button")?.setAttribute("data-testid", `${state.id}-toggle`);
    const rows = [...frame.querySelectorAll('div[tabindex="0"]')];
    telemetryRowKeys(state.props.stats).forEach((key, index) => rows[index]?.setAttribute("data-testid", `${state.id}-${key}`));
  }
};

export function WorkStatusTelemetrySectionFixture() {
  return <StaticFixture translated={false} />;
}

export function WorkStatusTelemetrySectionRtlFixture() {
  return <StaticFixture translated />;
}

function StaticFixture({ translated }: { translated: boolean }) {
  React.useState(() => {
    useUIStore.setState({ workStatusExpandedSections: { telemetry: true } });
    if (translated) void useI18nStore.getState().setLocale("ar");
    return null;
  });
  return (
    <SyncProvider sdk={sdk} directory={TELEMETRY_DIRECTORY}>
      <I18nProvider>
        <SeedSyncStore />
        <PortalsInFixture />
        <Tagger apply={tagRows} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {workStatusTelemetrySectionStates.map(({ id, width, direction, sessionId }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <WorkStatusTelemetrySection sessionId={sessionId} directory={TELEMETRY_DIRECTORY} />
            </div>
          ))}
        </div>
      </I18nProvider>
    </SyncProvider>
  );
}

function LiveContent() {
  const { childStores } = useSyncRuntime();
  const [transition, setTransition] = React.useState<TelemetryTransition>("waiting");
  const publish = React.useCallback((next: TelemetryTransition) => {
    const store = childStores.ensureChild(TELEMETRY_DIRECTORY, { bootstrap: false });
    const sessionID = TELEMETRY_LIVE_SESSION;
    const reply = next === "corrected" ? telemetryCorrectedReply : telemetryLiveReply;
    const records: TelemetryRecord[] = next === "empty" ? [] : [telemetryLiveUser, reply];
    if (next === "busy" || next === "retry") records.push({ role: "user", id: "fixture-next", created: 8000 });
    store.setState({
      message: { [sessionID]: records.map((record) => toMessage(sessionID, record)) },
      part: { [reply.id]: reply.parts.map((part) => toPart(sessionID, reply.id, part)) },
      sessionStatusReady: next !== "waiting",
      sessionStatusInvalidated: next === "invalidated" ? { [sessionID]: true } : {},
      session_status: next === "busy" ? { [sessionID]: { type: "busy" } }
        : next === "retry" ? { [sessionID]: { type: "retry", attempt: 1, message: "retry", next: 0 } }
        : {},
    });
    setTransition(next);
  }, [childStores]);
  React.useLayoutEffect(() => publish("waiting"), [publish]);
  return (
    <div style={{ padding: 16 }}>
      <div data-testid={`${TELEMETRY_LIVE_ID}-frame`} style={{ width: 320 }}>
        <WorkStatusTelemetrySection
          sessionId={transition === "other-session" ? "other-session" : TELEMETRY_LIVE_SESSION}
          directory={transition === "other-directory" ? "/other" : TELEMETRY_DIRECTORY}
        />
      </div>
      {telemetryTransitions.map((next) => (
        <button key={next} type="button" data-testid={`telemetry-${next}`} onClick={() => publish(next)}>{next}</button>
      ))}
    </div>
  );
}

function tagLive(root: HTMLElement) {
  root.querySelector("section[data-work-status-section]")?.setAttribute("data-testid", TELEMETRY_LIVE_ID);
  root.querySelector("[data-work-status-heading] button")?.setAttribute("data-testid", `${TELEMETRY_LIVE_ID}-toggle`);
}

export function WorkStatusTelemetrySectionLiveFixture() {
  React.useState(() => useUIStore.setState({ workStatusExpandedSections: {} }));
  return (
    <SyncProvider sdk={sdk} directory={TELEMETRY_DIRECTORY}>
      <I18nProvider>
        <PortalsInFixture />
        <LiveContent />
        <Tagger apply={tagLive} />
      </I18nProvider>
    </SyncProvider>
  );
}
