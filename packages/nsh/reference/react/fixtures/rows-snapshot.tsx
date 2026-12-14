import { useCallback, useEffect, useRef, useState } from "react";

import { RowsSnapshot } from "@/components/chat/timeline/RowsSnapshot";

import { emptyRows, equivalentRows, initialRows, rowsSnapshotReferences, rowsSnapshotStates } from "../../../src/ui/rows-snapshot.states";

function RowsSnapshotLifecycle() {
  const [rows, setRows] = useState(initialRows);
  const [replacement, setReplacement] = useState(false);
  const [mounted, setMounted] = useState(true);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const update = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      switch (event.detail) {
        case "same": setRows((current) => current); break;
        case "equivalent": setRows(equivalentRows); break;
        case "empty": setRows(emptyRows); break;
        case "initial": setRows(initialRows); break;
        case "replace-callback": setReplacement(true); break;
        case "mount": setMounted(true); break;
        case "unmount": setMounted(false); break;
      }
    };
    window.addEventListener("rows-snapshot:update", update);
    return () => window.removeEventListener("rows-snapshot:update", update);
  }, []);
  const record = useCallback((previous: typeof initialRows, next: typeof initialRows) => {
    const log = frame.current;
    if (!log) return;
    const change = `${replacement ? "replacement" : "primary"}:${rowsSnapshotReferences.get(previous)}→${rowsSnapshotReferences.get(next)}`;
    log.dataset.changes = [log.dataset.changes, change].filter(Boolean).join("\n");
  }, [replacement]);
  return <div ref={frame} hidden>{mounted ? <RowsSnapshot rows={rows} onBeforeChange={record} /> : null}</div>;
}

export function RowsSnapshotFixture() {
  const interactive = new URLSearchParams(location.search).get("interactive") === "1";
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {rowsSnapshotStates.map(({ id, width, direction, props }) => (
        <div key={id} data-testid={`${id}-frame`} dir={direction} style={{ width, height: 8 }}>
          {interactive && id === "rows-snapshot-base"
            ? <RowsSnapshotLifecycle />
            : <RowsSnapshot rows={props.rows} onBeforeChange={() => undefined} />}
        </div>
      ))}
    </div>
  );
}
