import { useEffect, useRef, useState } from "react";

import { OpenCodeHeapSnapshot } from "@/components/ui/OpenCodeHeapSnapshot";
import { OpenCodeStatusDialog } from "@/components/ui/OpenCodeStatusDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { useUIStore } from "@/stores/useUIStore";

import {
  HEAP_ROW_WIDTH,
  heapPartIds,
  STATUS_FRAME,
  heapSnapshotRows,
  statusDialogStates,
  statusTestIds as ids,
} from "../../../src/ui/opencode-status/opencode-status.states";
import type { StatusDialogUnit } from "../../../src/ui/opencode-status/opencode-status.states";

const outcomes = heapSnapshotRows.map((row) => row.state).filter((state) => state.kind !== "idle");

export function HeapSnapshotFixture() {
  const root = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const queue = [...outcomes];
    opencodeClient.writeHeapSnapshot = () => {
      const next = queue.shift();
      if (next?.kind === "written") return Promise.resolve({ path: next.path });
      if (next?.kind === "failed") return Promise.reject(new Error("failed"));
      return new Promise(() => {});
    };
    for (const row of heapSnapshotRows.slice(1)) {
      root.current?.querySelector<HTMLButtonElement>(`[data-testid="${row.id}"] button:last-child`)?.click();
    }
    const tag = () => {
      for (const row of heapSnapshotRows) {
        const element = root.current?.querySelector(`[data-testid="${row.id}"] > div`);
        element?.querySelector("p")?.setAttribute("data-testid", heapPartIds(row.id).status);
        const buttons = [...(element?.querySelectorAll("button") ?? [])];
        buttons.at(-1)?.setAttribute("data-testid", heapPartIds(row.id).action);
        if (buttons.length > 1) buttons[0]?.setAttribute("data-testid", heapPartIds(row.id).path);
      }
    };
    tag();
    const observer = new MutationObserver(tag);
    if (root.current) observer.observe(root.current, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return (
    <I18nProvider>
      <div ref={root} style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16, width: HEAP_ROW_WIDTH }}>
        {heapSnapshotRows.map((row) => (
          <div key={row.id} data-testid={row.id}>
            <OpenCodeHeapSnapshot />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}

function label(popup: Element) {
  popup.setAttribute("data-testid", ids.popup);
  const [actions, log, snapshot] = [...popup.children].slice(1);
  actions?.setAttribute("data-testid", ids.actions);
  actions?.children[0]?.setAttribute("data-testid", ids.copy);
  actions?.children[1]?.setAttribute("data-testid", ids.download);
  log?.setAttribute("data-testid", ids.log);
  log?.querySelector("pre")?.setAttribute("data-testid", ids.logText);
  snapshot?.setAttribute("data-testid", ids.snapshot);
}

function StatusFrame({ unit }: { unit: StatusDialogUnit }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    useUIStore.setState({ isOpenCodeStatusDialogOpen: true, openCodeStatusText: statusDialogStates[unit].text });
  }, [unit]);
  useEffect(() => {
    if (!frame) return;
    const tag = () => {
      const popup = frame.querySelector('[data-slot="dialog-content"]');
      if (!popup) return false;
      label(popup);
      return true;
    };
    if (tag()) return;
    const observer = new MutationObserver(() => {
      if (tag()) observer.disconnect();
    });
    observer.observe(frame, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [frame]);
  return (
    <div ref={setFrame} style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", ...STATUS_FRAME }}>
      {frame ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <OpenCodeStatusDialog />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}

export function StatusDialogFixture() {
  return <StatusFrame unit="status-dialog" />;
}

export function StatusDialogEmptyFixture() {
  return <StatusFrame unit="status-dialog-empty" />;
}
