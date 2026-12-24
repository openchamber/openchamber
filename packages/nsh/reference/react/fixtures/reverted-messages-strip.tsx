import * as React from "react";
import { OpenCode } from "@opencode/client";

import { RevertedMessagesStrip } from "@/components/chat/RevertedMessagesStrip";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { CONTEXT_METADATA_KEY } from "@/lib/messages/contextParts";
import { opencodeClient } from "@/lib/opencode/client";
import type { Message, Part, Session } from "@/lib/opencode/model";
import { hideRevertBar, showRevertBar } from "@/sync/revert-bar-visibility";
import { SyncProvider, useDirectoryStore } from "@/sync/sync-context";

import { revertedBoundaryOf, revertedMessagesStripStates, revertedPromptID } from "../../../src/ui/reverted-messages-strip.states";
import type { RevertedMessagesStripState } from "../../../src/ui/reverted-messages-strip.states";
import { PortalsInFixture } from "./portals";

const directory = "/reverted-strip";
const sdk = OpenCode.make({
  baseUrl: "http://revert.test",
  fetch: () => new Promise<Response>(() => undefined),
});

function seed(states: readonly RevertedMessagesStripState[]) {
  const session: Session[] = [];
  const message: Record<string, Message[]> = {};
  const part: Record<string, Part[]> = {};

  for (const state of states) {
    const sessionID = state.id;
    const boundary = revertedBoundaryOf(state);
    session.push({
      id: sessionID, directory, projectID: "reverted-fixture", title: sessionID, cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 0, updated: 1 },
      revert: boundary ? { messageID: `${sessionID}-${boundary}` } : undefined,
    });

    const records: Message[] = [];
    message[sessionID] = records;
    state.prompts.forEach((prompt, index) => {
      const localID = revertedPromptID(index);
      const id = `${sessionID}-${localID}`;
      const time = { created: 10 + index * 2 };
      if (prompt.kind === "quote") {
        records.push({
          id: `${sessionID}-quote-${index + 1}`, sessionID, role: "synthetic", time: { created: time.created - 1 },
          text: prompt.value,
          metadata: { [CONTEXT_METADATA_KEY]: { kind: "chat-quote", quote: prompt.value, text: "" } },
        });
      }
      if (prompt.kind === "subagent") {
        records.push({
          id, sessionID, role: "synthetic", time, text: "", description: prompt.value,
          metadata: { source: "subagent", childID: "child", state: "completed" },
        });
        return;
      }
      records.push({ id, sessionID, role: "user", time });
      const partBase = { id: `${id}-part`, messageID: id, sessionID };
      part[id] = prompt.kind === "file"
        ? [{ ...partBase, type: "file", filename: prompt.value, mime: "application/pdf", url: "file:///docs/notes.pdf" }]
        : [{ ...partBase, type: "text", text: prompt.kind === "text" ? prompt.value : "" }];
    });
  }
  return { session, message, part };
}

function setID(element: Element | null | undefined, id: string) {
  if (element && element.getAttribute("data-testid") !== id) element.setAttribute("data-testid", id);
}

function Frame({ state }: { state: RevertedMessagesStripState }) {
  const { id, width, direction } = state;
  const frame = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const tag = () => {
      const group = frame.current?.querySelector('[role="group"]');
      setID(group, id);
      const toggle = group?.querySelector<HTMLButtonElement>("[aria-expanded]");
      const restoreTrigger = group?.querySelector('span[data-slot="tooltip-trigger"]');
      const restore = restoreTrigger?.querySelector<HTMLButtonElement>("button");
      setID(toggle, `${id}-toggle`);
      setID(restore, `${id}-restore`);
      const listID = toggle?.getAttribute("aria-controls");
      const list = listID ? document.getElementById(listID) : null;
      setID(list, `${id}-list`);
      Array.from(list?.children ?? []).forEach((row, index) => setID(row, `${id}-row-${revertedPromptID(index)}`));
      for (const [trigger, kind] of [[toggle, "toggle"], [restoreTrigger, "restore"]] as const) {
        const description = trigger?.getAttribute("aria-describedby");
        if (description) setID(document.getElementById(description), `${id}-${kind}-tip`);
      }
    };

    tag();
    if (state.expanded) frame.current?.querySelector<HTMLButtonElement>("[aria-expanded=false]")?.click();
    if (state.restore === "pending") frame.current?.querySelector<HTMLButtonElement>(`[data-testid="${id}-restore"]`)?.click();
    const observer = new MutationObserver(tag);
    observer.observe(document.body, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ["aria-expanded", "aria-describedby"],
    });
    return () => observer.disconnect();
  }, [id, state]);

  return (
    <div dir={direction} data-testid={`${id}-frame`} ref={frame} style={{ width }}>
      <RevertedMessagesStrip sessionId={id} directory={directory} />
    </div>
  );
}

function Stand({ states }: { states: readonly RevertedMessagesStripState[] }) {
  const store = useDirectoryStore(directory, { bootstrap: false });
  const [ready, setReady] = React.useState(false);

  React.useEffect(() => {
    const data = seed(states);
    store.setState(data);
    const hidden = states.filter((state) => state.takenBack);
    for (const state of hidden) hideRevertBar(state.id, `${state.id}-${revertedBoundaryOf(state)}`);

    const originalClear = opencodeClient.clearRevert;
    const originalRead = opencodeClient.getSession;
    opencodeClient.clearRevert = async (id, dir) => {
      const state = states.find((entry) => entry.id === id);
      if (!state) return originalClear.call(opencodeClient, id, dir);
      if (state.restore === "pending") return new Promise<void>(() => undefined);
      if (state.restore === "fail") throw new Error("Fixture restore failed");
    };
    opencodeClient.getSession = async (id, dir) => {
      const restore = states.find((state) => state.id === id)?.restore;
      if (restore === "pending") return new Promise<Session>(() => undefined);
      if (restore === "fail") throw new Error("Fixture restore failed");
      const entry = data.session.find((candidate) => candidate.id === id);
      return entry ? { ...entry, revert: undefined } : originalRead.call(opencodeClient, id, dir);
    };
    setReady(true);

    return () => {
      opencodeClient.clearRevert = originalClear;
      opencodeClient.getSession = originalRead;
      for (const state of hidden) showRevertBar(state.id, `${state.id}-${revertedBoundaryOf(state)}`);
    };
  }, [states, store]);

  React.useEffect(() => {
    const tag = () => setID(document.querySelector('[data-sonner-toast][data-type="error"]'), "reverted-messages-strip-error-toast");
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  if (!ready) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: "48px 16px 16px" }}>
      {states.map((state) => <Frame key={state.id} state={state} />)}
      <Toaster />
    </div>
  );
}

export function RevertedMessagesStripFixture() {
  const requested = new URLSearchParams(location.search).get("state") ?? location.hash.slice(1);
  const selected = revertedMessagesStripStates.find(({ id }) => id === requested);
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <PortalsInFixture />
        <SyncProvider sdk={sdk} directory={directory}>
          <Stand states={selected ? [selected] : revertedMessagesStripStates} />
        </SyncProvider>
      </TooltipProvider>
    </I18nProvider>
  );
}
