import * as React from "react";
import { OpenCode } from "@opencode/client";

import { SubagentToolPartContent } from "@/components/chat/message/parts/toolRow/SubagentToolPartContent";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { useGuestsStore } from "@/lib/guests/store";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { opencodeClient } from "@/lib/opencode/client";
import type { Message, Session } from "@/lib/opencode/model";
import { subagentCancellationNote } from "@/lib/opencode/subagent-run";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { replaceGlobalSessionStatusById } from "@/sync/global-session-status";
import { SyncProvider, useChildStoreManager } from "@/sync/sync-context";

import { childSession, directory, parentSession, subagentPart, subagentToolPartContentStates } from "../../../src/ui/subagent-tool-part-content.states";
import { Tagger } from "./tag";

type State = typeof subagentToolPartContentStates[number];
const sdk = OpenCode.make({ baseUrl: "http://fixture.test", fetch: () => new Promise<Response>(() => {}) });

function records(state: State): Message[] {
  const phase = state.phase;
  if (phase?.kind === "finished") {
    const { run } = phase;
    return [{
      id: "report", role: "synthetic", sessionID: parentSession, time: { created: run.reportedAt },
      text: `<subagent sessionID="${run.childSessionID}" state="${run.state}" description="Look around">\n${run.output}\n</subagent>`,
      description: run.description, metadata: { source: "subagent", childID: run.childSessionID, agent: run.agent, state: run.state },
    }];
  }
  if (!state.stopped) return [];
  return [{
    id: "note", role: "synthetic", sessionID: parentSession, time: { created: 2_000 },
    ...subagentCancellationNote({ childSessionID: childSession, description: "Look around" }),
  }];
}

function Row({ state }: { state: State }) {
  const { t } = useI18n();
  const manager = useChildStoreManager();
  const [ready, setReady] = React.useState(false);
  const [expanded, setExpanded] = React.useState(state.expanded ?? false);
  React.useLayoutEffect(() => {
    const session: Session = {
      id: childSession, parentID: parentSession, directory, projectID: "project", title: "Look around", agent: "explore", cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: state.infer ? 1_100 : 800, updated: 1_200 },
    };
    const store = manager.ensureChild(directory, { bootstrap: false });
    store.setState({
      session: state.child ? [session] : [],
      message: {
        [parentSession]: records(state),
        [childSession]: [{
          id: "child-message", sessionID: childSession, role: "assistant", agent: "explore",
          modelID: "fixture", providerID: "fixture", time: { created: 1_200, completed: 1_300 },
        }],
      },
      part: {
        "child-message": [{ id: "child-text", sessionID: childSession, messageID: "child-message", type: "text", text: "src/child-work.ts" }],
      },
    });
    replaceGlobalSessionStatusById(new Map(state.phase?.kind === "running" ? [[childSession, { status: { type: "busy" }, directory }]] : []));
    const stop = opencodeClient.stopSubagent;
    opencodeClient.stopSubagent = async () => {
      if (state.failStop) throw new Error("Fixture stop failed");
    };
    setReady(true);
    return () => { opencodeClient.stopSubagent = stop; };
  }, [manager, state]);
  const tag = React.useCallback((root: HTMLElement) => {
    const row = root.querySelector('[role="button"]:not(button)');
    row?.setAttribute("data-testid", `${state.id}-header`);
    row?.parentElement?.setAttribute("data-testid", state.id);
    for (const button of row?.querySelectorAll("button") ?? []) {
      if (button.getAttribute("aria-label") === t("chat.toolPart.subagent.stop")) button.setAttribute("data-testid", `${state.id}-stop`);
    }
  }, [state.id, t]);
  return <>
    {ready ? <SubagentToolPartContent part={subagentPart(state)} isExpanded={expanded} isMobile={state.narrow === true} onToggle={() => setExpanded((value) => !value)} /> : null}
    <Tagger apply={tag} />
  </>;
}

function Fixture({ state }: { state: State }) {
  React.useState(() => {
    useDirectoryStore.setState({ currentDirectory: directory });
    useGuestsStore.setState({ status: "ready", guests: [], runtimeKey: "fixture" });
    if (state.rtl) useI18nStore.getState().setLocale("ar");
  });
  return (
    <I18nProvider>
      <ThemeSystemProvider>
        <TooltipProvider>
          <SyncProvider sdk={sdk} directory={directory}>
            <div dir={state.rtl ? "rtl" : "ltr"} style={{ width: state.narrow ? 260 : 640 }}>
              <Row state={state} />
            </div>
          </SyncProvider>
        </TooltipProvider>
      </ThemeSystemProvider>
    </I18nProvider>
  );
}

export function SubagentToolPartContentFixture() {
  return <Fixture state={subagentToolPartContentStates[0]} />;
}

export const subagentToolPartContentVariants = subagentToolPartContentStates.slice(1).map((state) => (
  [`subagent-tool-part-content-${state.id}`, () => <Fixture state={state} />] as const
));
