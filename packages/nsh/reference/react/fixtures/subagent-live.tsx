import { useLayoutEffect, useState } from "react";
import { SubagentActivityText, SubagentContextValue } from "@/components/chat/work-status/SubagentLive";
import { Button } from "@/components/ui/button";
import { PauseClock } from "@/components/ui/pause-clock";
import { useDurationTickerNow } from "@/hooks/useDurationTicker";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { useConfigStore } from "@/stores/useConfigStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { activitySample, activityStates, contextProviders, contextStates, fixtureDirectory, fixtureLocale } from "../../../src/ui/subagent-live.states";
import { Tag } from "./tag";

function useProvidersAgainAfterStoreStartReset(loadedLocale: string) {
  useLayoutEffect(() => {
    useConfigStore.setState({ providers: contextProviders });
  }, [loadedLocale]);
}

export function SubagentActivityTextFixture() {
  const locale = useI18nStore((state) => state.locale);
  const ready = locale === fixtureLocale;
  useProvidersAgainAfterStoreStartReset(locale);
  const [live, setLive] = useState(false);
  useLayoutEffect(() => {
    const previous = useConfigStore.getState().providers;
    void useI18nStore.getState().setLocale(fixtureLocale);
    return () => useConfigStore.setState({ providers: previous });
  }, []);
  return ready ? (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4, padding: 16 }}>
      <Button data-testid="subagent-live-enable-clock" variant="outline" size="sm" onClick={() => setLive(true)}>Start live clock</Button>
      <Rows key={live ? "live" : "paused"} live={live} />
    </div>
  ) : null;
}

function ClockMarks({ start }: { start: number }) {
  const elapsed = useDurationTickerNow(true) - start;
  return (
    <>
      {elapsed >= 950 ? <div data-testid="subagent-live-first-second" style={{ width: 4, height: 4 }} /> : null}
      {elapsed >= 1_950 ? <div data-testid="subagent-live-second-second" style={{ width: 4, height: 4 }} /> : null}
    </>
  );
}

function Rows({ live }: { live: boolean }) {
  const [fixture] = useState(() => {
    const childStores = new ChildStoreManager({ seedsSessions: () => false });
    const runtimeKey = "reference:subagent-live";
    const currentDirectory = "/unrelated";
    const start = Date.now();
    const samples = activityStates.map((state) => activitySample(state, start, live));
    childStores.ensureChild(currentDirectory, { bootstrap: false }).setState({ status: "complete" });
    const activityStore = childStores.ensureChild(fixtureDirectory, { bootstrap: false });
    activityStore.setState({
      status: "complete",
      message: Object.fromEntries(samples.map(({ props, messages }) => [props.childId, messages])),
      part: Object.fromEntries(samples.flatMap(({ parts }) => parts.map((part) => [part.messageID, parts]))),
      session_status: Object.fromEntries(samples.map(({ props, status }) => [props.childId, status])),
    });
    for (const { props } of contextStates) {
      const store = childStores.ensureChild(props.child.directory || props.directory, { bootstrap: false });
      store.setState((state) => ({ status: "complete", message: { ...state.message, [props.child.id]: props.messages } }));
    }
    return {
      samples, start,
      runtime: {
        childStores, runtimeKey, sdk: opencodeClient.getSdkClient(),
        currentDirectory: { get: () => currentDirectory, subscribe: () => () => undefined },
        messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
      },
    };
  });
  useLayoutEffect(() => () => fixture.runtime.messageLoader.dispose(), [fixture]);
  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={fixture.runtime}>
        <PauseClock paused={!live}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
            {activityStates.map(({ id, width, direction, quiet }, index) => (
              <div key={id} dir={direction ?? "ltr"} data-testid={`${id}-frame`} style={{ width }}>
                <div data-testid={id} className="text-[12px] leading-4 text-muted-foreground">
                  <SubagentActivityText {...fixture.samples[index].props} quiet={quiet == null ? quiet : <span>{quiet}</span>} />
                </div>
              </div>
            ))}
            {live ? <ClockMarks start={fixture.start} /> : null}
            {contextStates.map(({ id, width, direction, props: { child, directory } }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} className="flex flex-col items-start" style={{ width }}>
                <Tag id={id}>
                  <SubagentContextValue child={child} directory={directory} />
                </Tag>
              </div>
            ))}
          </div>
        </PauseClock>
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}
