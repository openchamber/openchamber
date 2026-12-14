import { useEffect, useLayoutEffect, useState } from "react";

import { opencodeClient } from "@/lib/opencode/client";
import { ThemeStateAttributes } from "@/lib/theme/ThemeStateAttributes";
import { useConfigStore } from "@/stores/useConfigStore";
import { ChildStoreManager } from "@/sync/child-store";
import { replaceGlobalSessionStatusById, useGlobalSessionStatusStore } from "@/sync/global-session-status";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";
import type { SyncRuntime } from "@/sync/sync-runtime-context";

import {
  themeStateAttributesStates,
  themeStateFixtureDirectory as directory,
  themeStateFixtureHours,
  themeStateMatches,
} from "../../../src/ui/theme-state-attributes.states";
import type { ThemeStateFixture } from "../../../src/ui/theme-state-attributes.states";

function createRuntime(): SyncRuntime {
  const childStores = new ChildStoreManager({ seedsSessions: () => false });
  const runtimeKey = "theme-fixture";
  return {
    sdk: opencodeClient.getSdkClient(),
    childStores,
    runtimeKey,
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    currentDirectory: { get: () => directory, subscribe: () => () => {} },
  };
}

function seed(runtime: SyncRuntime, { props }: ThemeStateFixture) {
  const sessionId = props.sessionId ?? null;
  const status = useGlobalSessionStatusStore.getState();
  const { currentSessionId, currentSessionDirectory } = useSessionUIStore.getState();
  const { currentAgentName } = useConfigStore.getState();
  const store = runtime.childStores.ensureChild(directory, { bootstrap: false });
  store.setState({
    session: sessionId ? [{
      id: sessionId,
      projectID: "theme",
      directory,
      title: "",
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1 },
      outcome: props.sessionFailed ? "failed" : undefined,
    }] : [],
    permission: sessionId && props.hasBlockingPermissions ? {
      [sessionId]: [{ id: "perm_theme", sessionID: sessionId, action: "read", resources: [] }],
    } : {},
    form: sessionId && props.hasBlockingForms ? {
      [sessionId]: [{ id: "form_theme", sessionID: sessionId, title: "", fields: [] }],
    } : {},
  });
  replaceGlobalSessionStatusById(new Map(sessionId && props.sessionTurnActivity
    ? [[sessionId, { status: { type: "busy" }, directory }]]
    : []));
  useSessionUIStore.setState({ currentSessionId: sessionId, currentSessionDirectory: props.sessionDirectory ?? null });
  useConfigStore.setState({ currentAgentName: props.agentName ?? undefined });

  const RealDate = Date;
  const now = new RealDate(2026, 0, 10, themeStateFixtureHours[props.daypart]).getTime();
  globalThis.Date = new Proxy(RealDate, {
    construct(target, args) {
      return Reflect.construct(target, args.length ? args : [now]);
    },
  });
  return () => {
    globalThis.Date = RealDate;
    useGlobalSessionStatusStore.setState(status);
    useSessionUIStore.setState({ currentSessionId, currentSessionDirectory });
    useConfigStore.setState({ currentAgentName });
  };
}

function ObserveRoot({ state, report }: { state: ThemeStateFixture; report: (matches: boolean) => void }) {
  useEffect(() => {
    const root = document.documentElement;
    report(themeStateMatches(state, {
      activity: root.getAttribute("data-oc-activity") ?? undefined,
      agent: root.getAttribute("data-oc-agent") ?? undefined,
      daypart: root.getAttribute("data-oc-daypart") ?? undefined,
    }));
  }, [report, state]);
  return null;
}

function MeasureState({ runtime, state, report }: {
  runtime: SyncRuntime;
  state: ThemeStateFixture;
  report: (matches: boolean) => void;
}) {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const restore = seed(runtime, state);
    setReady(true);
    return restore;
  }, [runtime, state]);
  return ready ? (
    <SyncRuntimeContext.Provider value={runtime}>
      <ThemeStateAttributes />
      <ObserveRoot state={state} report={report} />
    </SyncRuntimeContext.Provider>
  ) : null;
}

export function ThemeStateAttributesFixture() {
  const [runtime] = useState(createRuntime);
  const [results, setResults] = useState<boolean[]>([]);
  const state = themeStateAttributesStates[results.length];
  useEffect(() => () => {
    runtime.messageLoader.dispose();
    runtime.childStores.disposeAll();
  }, [runtime]);

  return (
    <div className="bg-background" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {!state && themeStateAttributesStates.map(({ id, width, direction }, index) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
          <div className="bg-background" data-testid={results[index] ? id : `${id}-unmatched`} style={{ width: 12, height: 12 }} />
        </div>
      ))}
      {state && <MeasureState key={state.id} runtime={runtime} state={state} report={(matches) => {
        setResults((previous) => previous.length === results.length ? [...previous, matches] : previous);
      }} />}
    </div>
  );
}
