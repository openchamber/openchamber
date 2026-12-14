import { useLayoutEffect } from "react";
import type { CSSProperties } from "react";

import { RemoteSessionRow } from "@/components/session/sidebar/sessions/RemoteSessionRow";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import {
  remoteSessionRowCached,
  remoteSessionRowDirectory,
  remoteSessionRowMenuItems,
  remoteSessionRowStates,
} from "../../../src/ui/remote-session-row.states";
import { Tagger } from "./tag";

let seeded = false;

function seedStores() {
  if (seeded) return;
  seeded = true;
  const marks = remoteSessionRowStates.flatMap(({ machine }) =>
    machine ? [{ id: machine.id, name: machine.name, serverId: machine.serverId, reach: machine.reach, state: "complete" }] : [],
  );
  useNodesStore.getState().applyMarks(parseNodeMarks(marks) ?? []);
  const cached = remoteSessionRowStates.flatMap((state) => {
    const session = remoteSessionRowCached(state);
    return session ? [[session.id, session] as const] : [];
  });
  useGlobalSessionsStore.setState({ entityById: new Map(cached) });
  const selected = remoteSessionRowStates.find((state) => state.selected);
  if (selected) {
    useSessionUIStore.setState({ currentSessionId: selected.remote.id, currentSessionDirectory: remoteSessionRowDirectory(selected) });
  }
}

function tagParts(root: HTMLElement) {
  for (const { id } of remoteSessionRowStates) {
    const frame = root.querySelector<HTMLElement>(`[data-testid="${id}-frame"]`);
    if (!frame) continue;
    const row = frame.querySelector<HTMLElement>('[role="button"]');
    if (!row) continue;
    row.setAttribute("data-testid", id);
    const [mark, title, status] = Array.from(row.children);
    mark?.setAttribute("data-testid", `${id}-mark`);
    mark?.querySelector("svg")?.setAttribute("data-testid", `${id}-icon`);
    title?.setAttribute("data-testid", `${id}-title`);
    status?.setAttribute("data-testid", `${id}-status`);
  }
}

function frameStyle(width: number, direction: "ltr" | "rtl"): CSSProperties {
  const uiStart = { "--oc-ui-start": direction === "rtl" ? "right" : "left" };
  return Object.assign({ width }, uiStart);
}

function RowOverlaysInFixture() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    let tooltipId: string | undefined;
    let menuId: string | undefined;
    const trackMark = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      const mark = event.target.closest<HTMLElement>('[data-testid$="-mark"]');
      if (mark) tooltipId = mark.dataset.testid?.replace(/-mark$/, "-tooltip");
    };
    const trackMenu = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      menuId = event.target.closest<HTMLElement>('[role="button"][data-testid]')?.dataset.testid;
    };
    const observer = new MutationObserver(() => {
      const tooltip = document.querySelector<HTMLElement>('[data-slot="tooltip-content"]');
      if (tooltip && tooltipId) {
        tooltip.dataset.testid = tooltipId;
      }
      const menu = document.querySelector<HTMLElement>('[role="menu"][data-slot="dropdown-menu-content"]');
      if (menu && menuId) {
        menu.firstElementChild?.setAttribute("data-testid", `${menuId}-menu-status`);
        menu.querySelectorAll('[role="menuitem"]').forEach((item, index) => {
          item.setAttribute("data-testid", `${menuId}-menu-${remoteSessionRowMenuItems[index]}`);
        });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    fixture.addEventListener("pointerover", trackMark);
    fixture.addEventListener("contextmenu", trackMenu, true);
    return () => {
      observer.disconnect();
      fixture.removeEventListener("pointerover", trackMark);
      fixture.removeEventListener("contextmenu", trackMenu, true);
    };
  }, []);
  return null;
}

export function RemoteSessionRowFixture() {
  seedStores();
  useLayoutEffect(() => {
    if (new URLSearchParams(location.search).get("lang") === "uk") void useI18nStore.getState().setLocale("uk");
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Tagger apply={tagParts} />
        <RowOverlaysInFixture />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {remoteSessionRowStates.map((state) => (
            <div
              key={state.id}
              dir={state.direction}
              data-testid={`${state.id}-frame`}
              style={frameStyle(state.width, state.direction)}
            >
              <RemoteSessionRow
                row={{ key: state.remote.id, kind: "remote-session", remote: state.remote, depth: state.depth, mixed: state.mixed, estimateSize: 32 }}
                onOpened={() => {
                  if (state.disconnectOnOpen && state.machine) {
                    useNodesStore.getState().noteStream(state.machine.id, "disconnected");
                  }
                }}
                renderRow={
                  state.renderRow
                    ? (row) => {
                      if (row.kind !== "session") throw new Error("Expected a converted session row");
                      return (
                        <div data-testid={`${state.id}-session`} style={{ paddingBlock: 5 }} className="typography-ui-label">
                          {row.node.session.title}
                        </div>
                      );
                    }
                    : undefined
                }
              />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
