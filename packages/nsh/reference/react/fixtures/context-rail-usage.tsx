import { useLayoutEffect, useState } from "react";
import { ContextRailTooltipDetails, ContextRing } from "@/components/layout/ContextRailUsage";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/ar";
import { dict as english } from "@/lib/i18n/messages/en";
import { opencodeClient } from "@/lib/opencode/client";
import type { Message, Session } from "@/lib/opencode/model";
import { useConfigStore } from "@/stores/useConfigStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import type { ContextRailTooltipDetailsProps } from "../../../src/ui/context-rail-usage";
import { contextRailDetailStates, contextRailRingStates, contextRailUsageSession } from "../../../src/ui/context-rail-usage.states";
import { Tag, Tagger } from "./tag";

const DIRECTORY = "/context-rail-usage-reference";
const PROVIDER = "context-rail-reference";
const MODEL = "large-window";
const ROWS = ["used", "limit", "cost", "session", "subagents"];
const tokens = (input: number) => ({ input, output: 0, reasoning: 0, cache: { read: 0, write: 0 } });

function session(id: string, cost: number, parentID?: string): Session {
  return {
    id, cost, parentID, directory: DIRECTORY, projectID: PROVIDER, title: id,
    time: { created: 0, updated: 0 },
    tokens: tokens(0),
  };
}

function useFixtureSync(id: string, { contextReading, costRollup }: ContextRailTooltipDetailsProps) {
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager({ seedsSessions: () => false });
    const runtimeKey = `reference:${id}`;
    const messageLoader = new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey });
    const messages: Message[] = [];
    const fill = contextReading?.fill;
    if (fill) {
      messages.push({
        id: `${id}-answer`, sessionID: contextRailUsageSession, role: "assistant", time: { created: 1 },
        agent: "build", providerID: PROVIDER, modelID: contextReading.limit === 2_000_000 ? MODEL : "default",
        tokens: tokens(fill.state === "measured" ? fill.totalTokens : 28_600),
      });
    }
    if (fill?.state === "compacted") {
      messages.push({
        id: `${id}-compaction`, sessionID: contextRailUsageSession, role: "compaction", time: { created: 2 },
        reason: "auto", status: "completed", summary: "",
      });
    }
    const sessions = costRollup ? [session(contextRailUsageSession, costRollup.ownCost)] : [];
  if (costRollup?.subagentCost) {
      sessions.push(
        session(`${id}-child`, 0.5, contextRailUsageSession),
        session(`${id}-grandchild`, 0.1827, `${id}-child`),
      );
    }
    if (id === "context-rail-usage-details-own-only") {
      sessions.push(session(`${id}-free-child`, 0, contextRailUsageSession), session(`${id}-unrelated`, 12));
    }
    childStores.ensureChild(DIRECTORY, { bootstrap: false }).setState({
      session: sessions,
      message: { [contextRailUsageSession]: messages },
    });
    return {
      childStores, messageLoader, runtimeKey, directory: DIRECTORY, sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => DIRECTORY, subscribe: () => () => undefined },
    };
  });
  useLayoutEffect(() => () => {
    sync.messageLoader.dispose();
    sync.childStores.disposeAll();
  }, [sync]);
  return sync;
}

function DetailsFrame({ id, width, direction, props }: (typeof contextRailDetailStates)[number]) {
  const sync = useFixtureSync(id, props);
  return (
    <div dir={direction} data-testid={`${id}-frame`} data-context-rail-details={id} style={{ display: "flow-root", width }}>
      <SyncRuntimeContext.Provider value={sync}>
        <SyncContext.Provider value={sync}>
          <ContextRailTooltipDetails showCostBreakdown={props.showCostBreakdown} />
        </SyncContext.Provider>
      </SyncRuntimeContext.Provider>
    </div>
  );
}

function tagDetails(root: HTMLElement) {
  for (const frame of root.querySelectorAll("[data-context-rail-details]")) {
    const id = frame.getAttribute("data-context-rail-details");
    const details = frame.firstElementChild;
    if (!details) continue;
    details.setAttribute("data-testid", `${id}`);
    Array.from(details.children).forEach((row, i) => row.setAttribute("data-testid", `${id}-${ROWS[i]}`));
  }
}

export function ContextRingFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const locale = useI18nStore.getState();
    const selected = useSessionUIStore.getState();
    const config = useConfigStore.getState();
    const params = new URLSearchParams(location.search);
    const localeOverride = params.get("locale") === "en" ? "en" : "ar";
    useI18nStore.setState({ locale: localeOverride, dictionary: localeOverride === "en" ? english : dict });
    useSessionUIStore.setState({
      currentSessionId: params.get("noSession") === "true" ? null : contextRailUsageSession,
      currentSessionDirectory: DIRECTORY,
    });
    useConfigStore.setState({
      currentProviderId: "", currentModelId: "",
      providers: [{
        id: PROVIDER, name: PROVIDER, activation: "enabled", package: PROVIDER,
        models: [{
          id: MODEL, modelID: MODEL, providerID: PROVIDER, name: MODEL, enabled: true, status: "active",
          capabilities: { tools: true, input: ["text"], output: ["text"] },
          variants: [], time: { released: 0 }, cost: [], limit: { context: 2_000_000, output: 0 },
        }],
      }],
    });
    setReady(true);
    return () => {
      useI18nStore.setState({ locale: locale.locale, dictionary: locale.dictionary });
      useSessionUIStore.setState({ currentSessionId: selected.currentSessionId, currentSessionDirectory: selected.currentSessionDirectory });
      useConfigStore.setState({ currentProviderId: config.currentProviderId, currentModelId: config.currentModelId, providers: config.providers });
    };
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider>
      <div dir="ltr" className="flex flex-col items-start gap-3 p-4">
        <div className="flex">
          {contextRailRingStates.map(({ id, width, direction, props: { percent, arcColor, className, currentColor } }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} className="flex items-center" style={{ width, color: currentColor }}>
              <Tag id={id}><ContextRing percent={percent} arcColor={arcColor} className={className} /></Tag>
            </div>
          ))}
        </div>
        {contextRailDetailStates.map((state) => <DetailsFrame key={state.id} {...state} />)}
        <Tagger apply={tagDetails} />
      </div>
    </I18nProvider>
  );
}
