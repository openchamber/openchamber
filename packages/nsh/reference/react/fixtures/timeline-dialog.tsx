import { useEffect, useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";
import { TimelineDialog } from "@/components/chat/TimelineDialog";
import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import type { Part, Session, UserMessage } from "@/lib/opencode/model";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncProvider, useDirectoryStore } from "@/sync/sync-context";

import {
  timelineDialogState, timelineEarlierMessages, timelineFixtureDirectory, timelineFixtureHeight, timelineFixtureSession,
} from "../../../src/ui/timeline-dialog.states";
import type { TimelineDialogState } from "../../../src/ui/timeline-dialog.states";
import { PortalsInFixture } from "./portals";

const directory = timelineFixtureDirectory;
const sessionId = timelineFixtureSession;
const sdk = OpenCode.make({ baseUrl: "http://timeline.test", fetch: () => new Promise<Response>(() => {}) });
const session: Session = {
  id: sessionId, projectID: "timeline-project", directory, title: "Timeline fixture", cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 0, updated: 1 },
};

function tagTimeline(frame: HTMLElement, state: TimelineDialogState, revertLabel: string, forkLabel: string) {
  const popup = frame.querySelector('[data-slot="dialog-content"]');
  if (!popup) return;
  const tag = (element: Element | null | undefined, part?: string) =>
    element?.setAttribute("data-testid", part ? `${state.id}-${part}` : state.id);
  tag(popup);
  tag(popup.querySelector('[data-slot="dialog-title"]'), "title");
  tag(popup.querySelector('[data-slot="dialog-description"]'), "description");
  tag(popup.querySelector('[data-slot="dialog-close"]'), "close");
  tag(popup.querySelector("input"), "search");
  const load = popup.querySelector("button.h-auto");
  tag(load, "load");
  tag(load?.querySelector("svg"), "load-spinner");
  const list = popup.querySelector(".overlay-scrollbar-wrapper > .overlay-scrollbar-container");
  tag(list, "list");
  tag(list?.querySelector(".text-center"), "empty");
  const turns = popup.querySelectorAll("button.uppercase");
  tag(turns[0], "previous");
  tag(turns[1], "latest");
  const turnContainer = turns[0]?.parentElement;
  tag(turns[0]?.nextElementSibling, "turn-separator");
  const footer = state.props.deviceInfo?.isMobile ? turnContainer : turnContainer?.parentElement;
  tag(footer, "footer");
  if (!state.props.deviceInfo?.isMobile) {
    tag(footer?.firstElementChild, "actions-title");
    const help = footer?.lastElementChild?.children;
    tag(help?.[0]?.querySelector("span"), "help-jump");
    tag(help?.[1]?.querySelector("span"), "help-revert");
    tag(help?.[2]?.querySelector("span"), "help-fork");
  }
  const tips = [...document.querySelectorAll('[data-slot="tooltip-content"]')];
  for (const row of popup.querySelectorAll<HTMLElement>("[data-timeline-message-id]")) {
    const rowId = `row-${row.dataset.timelineMessageId}`;
    tag(row, rowId);
    tag(row.querySelector(":scope > span"), `${rowId}-time`);
    tag(row.querySelector(":scope > p"), `${rowId}-preview`);
    if (row.previousElementSibling?.classList.contains("sticky")) {
      tag(row.previousElementSibling, `date-${row.dataset.timelineMessageId}`);
    }
    const buttons = row.querySelectorAll("button");
    const actionGroup = buttons[0]?.parentElement;
    if (actionGroup && getComputedStyle(actionGroup).display !== "none") {
      tag(buttons[0], `${rowId}-revert`);
      tag(buttons[1], `${rowId}-fork`);
      if (buttons[1]?.disabled) tag(buttons[1].querySelector("svg"), `${rowId}-fork-spinner`);
      for (const [index, label, action] of [[0, revertLabel, "revert"], [1, forkLabel, "fork"]] as const) {
        const labelled = buttons[index]?.getAttribute("aria-describedby");
        const tooltip = tips.find((node) => labelled ? node.id === labelled : node.textContent === label);
        if (tooltip && (labelled || row.matches(":hover"))) tag(tooltip, `${rowId}-${action}-tooltip`);
      }
    } else {
      buttons.forEach((button) => button.removeAttribute("data-testid"));
    }
  }
}

function SeededTimeline({ frame, state }: { frame: HTMLElement; state: TimelineDialogState }) {
  const { t, locale } = useI18n();
  const store = useDirectoryStore(directory, { bootstrap: false });
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(state.props.open);
  const [loaded, setLoaded] = useState(false);
  const seed = (messages: TimelineDialogState["messages"]) => {
    const users: UserMessage[] = messages.map(({ id, created }) => ({
      id, sessionID: sessionId, role: "user", time: { created },
    }));
    const parts: Record<string, Part[]> = Object.fromEntries(messages.map(({ id, text }) => [
      id, [text == null
        ? { id: `part-${id}`, sessionID: sessionId, messageID: id, type: "file", mime: "image/png", url: "file:///image.png" }
        : { id: `part-${id}`, sessionID: sessionId, messageID: id, type: "text", text }],
    ]));
    store.setState({ session: [session], message: { [sessionId]: users }, part: parts });
  };
  const stage = () => seed([...timelineEarlierMessages, ...state.messages]);

  useLayoutEffect(() => {
    seed(state.messages);
    const { revertToMessage, forkFromMessage } = useSessionUIStore.getState();
    const run = async () => {
      if (state.actionResult === "pending") await new Promise<never>(() => {});
      if (state.actionResult === "failure") throw new Error("Timeline fixture action failed");
    };
    useSessionUIStore.setState({
      revertToMessage: async () => { await run(); return { filesUnchanged: true }; },
      forkFromMessage: run,
    });
    setReady(true);
    return () => useSessionUIStore.setState({ revertToMessage, forkFromMessage });
  }, [store, state]);

  useLayoutEffect(() => {
    const tag = () => tagTimeline(frame, state, t("chat.timeline.actions.revertFromHere"), t("chat.timeline.actions.forkFromHere"));
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "aria-describedby"] });
    frame.addEventListener("pointerover", tag);
    frame.addEventListener("pointerout", tag);
    tag();
    return () => {
      observer.disconnect();
      frame.removeEventListener("pointerover", tag);
      frame.removeEventListener("pointerout", tag);
    };
  }, [frame, state, t]);

  if (!ready || locale !== state.locale) return null;
  return (
    <OverlayContainerContext.Provider value={frame}>
      <ChatColumnSessionContext.Provider value={{ sessionId: state.noSession ? null : sessionId, directory }}>
        {!open ? (
          <div className="flex flex-col items-start gap-2 p-4">
            <Button data-testid={`${state.id}-trigger`} variant="outline" onClick={() => setOpen(true)}>{t("chat.timeline.title")}</Button>
            <Button data-testid={`${state.id}-stage`} variant="outline" onClick={stage}>{t("chat.history.loadOlder")}</Button>
          </div>
        ) : null}
        <TimelineDialog
          open={open}
          onOpenChange={setOpen}
          canLoadEarlier={state.props.canLoadEarlier && !loaded}
          isLoadingEarlier={state.props.isLoadingEarlier}
          onLoadEarlier={() => { stage(); setLoaded(true); }}
          onScrollToMessage={async () => !state.navigationFails}
          onScrollByTurnOffset={() => {}}
          onResumeToLatest={() => {}}
        />
      </ChatColumnSessionContext.Provider>
    </OverlayContainerContext.Provider>
  );
}

function selectState() {
  const params = new URLSearchParams(location.search);
  return timelineDialogState(params.get("state") ?? (location.hash.slice(1) || params.get("unit") || undefined));
}

export function TimelineDialogFixture() {
  const [state, setState] = useState(selectState);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [prepared, setPrepared] = useState<TimelineDialogState | null>(null);

  useEffect(() => {
    const select = () => setState(selectState());
    window.addEventListener("hashchange", select);
    return () => window.removeEventListener("hashchange", select);
  }, []);

  useLayoutEffect(() => {
    const surface = window.__OPENCHAMBER_SURFACE__;
    const touch = Object.getOwnPropertyDescriptor(navigator, "maxTouchPoints");
    const agent = Object.getOwnPropertyDescriptor(navigator, "userAgent");
    window.__OPENCHAMBER_SURFACE__ = state.props.deviceInfo?.isMobile ? "mobile" : undefined;
    if (state.props.deviceInfo) Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 1 });
    if (state.props.deviceInfo?.isTablet) Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Tablet" });
    window.dispatchEvent(new Event("resize"));
    let active = true;
    void useI18nStore.getState().setLocale(state.locale).then(() => { if (active) setPrepared(state); });
    return () => {
      active = false;
      window.__OPENCHAMBER_SURFACE__ = surface;
      if (touch) Object.defineProperty(navigator, "maxTouchPoints", touch);
      else Reflect.deleteProperty(navigator, "maxTouchPoints");
      if (agent) Object.defineProperty(navigator, "userAgent", agent);
      else Reflect.deleteProperty(navigator, "userAgent");
      window.dispatchEvent(new Event("resize"));
    };
  }, [state]);

  return (
    <div ref={setFrame} dir={state.direction} style={{
      position: "relative", transform: "translateZ(0)", overflow: "hidden", width: state.width, height: timelineFixtureHeight,
    }}>
      {frame && prepared === state ? (
        <SyncProvider sdk={sdk} directory={directory}>
          <I18nProvider>
            <TooltipProvider>
              <SeededTimeline key={state.id} frame={frame} state={state} />
              <PortalsInFixture />
            </TooltipProvider>
          </I18nProvider>
        </SyncProvider>
      ) : null}
    </div>
  );
}
