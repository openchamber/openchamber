import { useLayoutEffect, useState } from "react";

import { WorkStatusWarmingToggle } from "@/components/chat/work-status/WorkStatusWarmingToggle";
import { PauseClock } from "@/components/ui/pause-clock";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/de";
import { createRuntimeOpencodeClient } from "@/lib/opencode/client";
import { useSessionWarmingStore } from "@/stores/useSessionWarmingStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { warmingFixtureGeometry as geometry, workStatusWarmingToggleStates } from "../../../src/ui/work-status-warming-toggle.states";
import { Tag } from "./tag";

function startFixture() {
  const params = new URLSearchParams(location.search);
  const childStores = new ChildStoreManager();
  const sdk = createRuntimeOpencodeClient({ baseUrl: location.origin });
  const runtimeKey = "work-status-warming-toggle";
  const now = Date.now();
  const sessions = Object.fromEntries(workStatusWarmingToggleStates.flatMap(({ props, warmFor }) => {
    const until = warmFor === undefined ? props.warmUntil : now + warmFor;
    if (props.sessionId && props.directory && props.parentID) {
      childStores.ensureChild(props.directory, { bootstrap: false }).setState({
        session: [{
          id: props.sessionId,
          parentID: props.parentID,
          directory: props.directory,
          title: props.sessionId,
          projectID: "fixture",
          cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
          time: { created: 1, updated: 1 },
        }],
      });
    }
    return until !== undefined && props.sessionId ? [[props.sessionId, until]] : [];
  }));
  useI18nStore.setState({ locale: "de", dictionary: dict, loadingLocale: null });
  useSessionWarmingStore.setState({
    enabled: params.get("disabled") !== "true",
    sessions,
    setSessionWarm: async (sessionId, directory, warm) => {
      const state = workStatusWarmingToggleStates.find(({ props }) => props.sessionId === sessionId && props.directory === directory);
      if (!state || state.reject) throw new Error("Warming request failed");
      useSessionWarmingStore.setState(({ sessions: current }) => {
        const next = { ...current };
        if (warm) next[sessionId] = null;
        else delete next[sessionId];
        return { sessions: next };
      });
    },
  });
  return {
    childStores,
    sdk,
    runtimeKey,
    messageLoader: new SessionMessageLoader(childStores, { sdk, runtimeKey }),
    currentDirectory: { get: () => "/workspace", subscribe: () => () => {} },
  };
}

function WarmingPortals() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const tag = () => {
      for (const closed of document.querySelectorAll('[data-slot="tooltip-content"][data-closed][data-testid]')) {
        closed.removeAttribute("data-testid");
      }
      const trigger = fixture.querySelector<HTMLElement>('[data-slot="tooltip-trigger"][data-popup-open][data-testid]');
      const popup = document.querySelector<HTMLElement>('[data-slot="tooltip-content"][data-open]');
      if (!trigger || !popup) return;
      popup.dataset.testid = `${trigger.dataset.testid}-tooltip`;
      let portal = popup;
      while (portal.parentElement && portal.parentElement !== document.body && portal.parentElement !== fixture) {
        portal = portal.parentElement;
      }
      if (portal.parentElement === document.body) fixture.append(portal);
    };
    tag();
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-open", "data-closed", "data-popup-open"] });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function WorkStatusWarmingToggleFixture() {
  const [runtime] = useState(startFixture);
  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={runtime}>
        <PauseClock paused>
          <WarmingPortals />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: geometry.gap, padding: `${geometry.paddingBlock}px ${geometry.paddingInline}px` }}>
            {workStatusWarmingToggleStates.map(({ id, width, direction, props, warmFor }) => (
              <div
                key={id}
                dir={direction}
                data-testid={`${id}-frame`}
                style={{ display: "flex", alignItems: "center", width, height: geometry.rowHeight }}
                onMouseEnter={warmFor === undefined ? undefined : () => {
                  const { sessionId } = props;
                  if (sessionId) useSessionWarmingStore.setState(({ sessions }) => ({
                    sessions: { ...sessions, [sessionId]: Date.now() + warmFor },
                  }));
                }}
              >
                <Tag id={id}>
                  <WorkStatusWarmingToggle sessionId={props.sessionId} directory={props.directory} />
                </Tag>
              </div>
            ))}
          </div>
          <Toaster />
        </PauseClock>
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}
