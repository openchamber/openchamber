import { useLayoutEffect, useState } from "react";

import { BackgroundShellsStrip } from "@/components/chat/BackgroundShellsStrip";
import { stopForegroundShell } from "@/components/chat/message/parts/foregroundShellStop";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ClockPausedContext } from "@/hooks/clockPausedContext";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { resetBackgroundImages, useBackgroundImagesStore } from "@/sync/background-images";
import { applyBackgroundShellEvents, resetBackgroundShells, useBackgroundShellsStore } from "@/sync/background-shells";

import { backgroundShellsStripStates, CHILD_SESSION_DIRECTORY, FIXTURE_CLOCK_AHEAD_MS } from "../../../src/ui/background-shells-strip.states";
import type { BackgroundShellsStripState } from "../../../src/ui/background-shells-strip.states";
import { Tagger } from "./tag";

function session(id: string, directory: string, parentID?: string): Session {
  return {
    id, parentID, directory, projectID: "project", title: id, cost: 0,
    time: { created: 1, updated: 1 },
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  };
}

function useFixtureStores() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const start = Date.now() + FIXTURE_CLOCK_AHEAD_MS;
    const previousSessions = useGlobalSessionsStore.getState().entityById;
    const { locale, dictionary } = useI18nStore.getState();
    const stop = opencodeClient.stopBackgroundShells;
    const background = opencodeClient.backgroundSessionWork;
    const sessions = backgroundShellsStripStates.flatMap((state) => [
      session(state.id, state.directory),
      session(state.childSessionId, CHILD_SESSION_DIRECTORY, state.id),
      session(state.unrelatedSessionId, state.directory),
    ]);
    const shells = backgroundShellsStripStates.flatMap((state) => state.shells.map((shell) => ({
      ...shell, startedAt: start + shell.startedAt,
    })));
    const images = backgroundShellsStripStates.flatMap((state) => state.images.map((image) => ({
      ...image, startedAt: start + image.startedAt, inSpace: false,
    })));
    useGlobalSessionsStore.setState({ entityById: new Map(sessions.map((value) => [value.id, value])) });
    useBackgroundShellsStore.setState({
      byId: new Map(shells.map((shell) => [shell.id, shell])),
      sessionIds: new Set(shells.map((shell) => shell.sessionID)),
    });
    useBackgroundImagesStore.setState({
      byId: new Map(images.map((image) => [image.id, image])),
      sessionIds: new Set(images.map((image) => image.sessionID)),
    });
    useI18nStore.setState({ locale: "fr", dictionary: french });

    opencodeClient.stopBackgroundShells = async (request) => {
      const state = backgroundShellsStripStates.find((item) => item.id === request.sessionID || item.childSessionId === request.sessionID);
      if (state?.stopResult === "fail" && request.sessionID === state.childSessionId) throw new Error("offline");
      if (state?.stopResult === "end") {
        applyBackgroundShellEvents(state.directory, request.shells.map(({ shellID }) => ({
          type: "shell.ended", properties: { shellID, end: { kind: "removed" }, endedAt: Date.now() },
        })));
      }
    };
    const release: Array<() => void> = [];
    opencodeClient.backgroundSessionWork = () => new Promise<never>((_, reject) => {
      release.push(() => reject(new Error("Fixture unmounted")));
    });
    const stoppingIds = new Set(backgroundShellsStripStates.flatMap((state) => state.foregroundStoppingIds));
    for (const shell of shells.filter((item) => stoppingIds.has(item.id))) {
      void stopForegroundShell({
        sessionID: shell.sessionID,
        sessionDirectory: shell.directory,
        shell: { shellID: shell.id, command: shell.command, shellDirectory: shell.directory },
      }, 300_000).catch(() => undefined);
    }

    setReady(true);
    return () => {
      release.forEach((reject) => reject());
      opencodeClient.backgroundSessionWork = background;
      opencodeClient.stopBackgroundShells = stop;
      resetBackgroundShells();
      resetBackgroundImages();
      useGlobalSessionsStore.setState({ entityById: previousSessions });
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);
  return ready;
}

function tag(element: Element | null | undefined, id: string) {
  element?.setAttribute("data-testid", id);
}

function tagRows(root: HTMLElement) {
  for (const state of backgroundShellsStripStates) {
    const { id } = state;
    const strip = root.querySelector(`[data-testid="${id}-frame"] > [role="group"]`);
    if (!strip) continue;
    tag(strip, id);
    const toggle = strip.querySelector("button[aria-expanded]");
    const header = toggle?.parentElement;
    if (header) {
      tag(header, `${id}-header`);
      tag(toggle, `${id}-toggle`);
      tag(header.querySelector("button:not([aria-expanded])"), `${id}-stop-all`);
    }
    const list = header ? header.nextElementSibling : strip;
    if (header) tag(list, `${id}-list`);
    for (const row of list?.children ?? []) {
      const details = row.querySelector('[data-slot="tooltip-trigger"].truncate');
      const spans = row.querySelectorAll(":scope > span.shrink-0:not([data-slot])");
      const elapsed = row.querySelector(":scope > span[title]");
      const stop = row.querySelector("button");
      const shell = state.shells.find((item) => item.command === details?.textContent);
      const image = state.images.find((job) => job.path.split(/[\\/]/).filter(Boolean).at(-1) === details?.textContent);
      if (stop && shell) {
        const rowId = `${id}-shell-${shell.id}`;
        tag(row, rowId);
        tag(details, `${rowId}-command`);
        tag(stop, `${rowId}-stop`);
        tag(elapsed, `${rowId}-elapsed`);
        if (shell.sessionID !== state.sessionId) tag(spans[0], `${rowId}-subagent`);
      } else if (image) {
        const rowId = `${id}-job-${image.id}`;
        tag(row, rowId);
        tag(details, `${rowId}-image`);
        tag(elapsed, `${rowId}-elapsed`);
        tag(spans[0], `${rowId}-generating`);
        if (image.sessionID !== state.sessionId) tag(spans[1], `${rowId}-subagent`);
      }
    }
  }
}

function TagTooltips() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const labelTooltips = () => {
      const trigger = fixture.querySelector<HTMLElement>('[data-slot="tooltip-trigger"][data-popup-open]');
      const id = trigger?.dataset.testid ?? trigger?.querySelector("button")?.dataset.testid;
      const tooltip = document.querySelector('[data-slot="tooltip-content"][data-open]:not([data-testid])');
      if (!id || !tooltip) return;
      tag(tooltip, `${id}-tooltip`);
      const portal = [...document.body.children].find((child) => child !== fixture && child.contains(tooltip));
      if (portal) fixture.append(portal);
    };
    const observer = new MutationObserver(labelTooltips);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-popup-open", "data-open"],
    });
    return () => observer.disconnect();
  }, []);
  return null;
}

function FixtureCase({ state }: { state: BackgroundShellsStripState }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (state.defaultExpanded) frame?.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')?.click();
  }, [frame, state.defaultExpanded]);
  return (
    <div ref={setFrame} data-testid={`${state.id}-frame`} dir={state.direction} style={{ width: state.width }}>
      <BackgroundShellsStrip sessionId={state.sessionId} directory={state.directory} />
    </div>
  );
}

export function BackgroundShellsStripFixture() {
  const ready = useFixtureStores();
  if (!ready) return null;
  const columns = [backgroundShellsStripStates.slice(0, 7), backgroundShellsStripStates.slice(7)];
  return (
    <I18nProvider>
      <ClockPausedContext.Provider value>
        <TooltipProvider delayDuration={0}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 32, padding: "64px 48px 16px" }}>
            {columns.map((column) => (
              <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
                {column.map((state) => <FixtureCase key={state.id} state={state} />)}
              </div>
            ))}
          </div>
          <Tagger apply={tagRows} />
          <TagTooltips />
        </TooltipProvider>
      </ClockPausedContext.Provider>
    </I18nProvider>
  );
}
