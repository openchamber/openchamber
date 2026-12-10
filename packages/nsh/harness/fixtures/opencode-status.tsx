import { signal, Storage, View } from "nsh";

import { HeapSnapshot } from "../../src/ui/opencode-status/heap-snapshot";
import { OpenCodeStatusDialog } from "../../src/ui/opencode-status/opencode-status-dialog";
import {
  HEAP_ROW_WIDTH,
  heapPartIds,
  HEAP_SNAPSHOT_PATH,
  STATUS_FRAME,
  heapSnapshotRows,
  statusDialogStates,
  statusTestIds as ids,
} from "../../src/ui/opencode-status/opencode-status.states";
import type { HeapSnapshotState, StatusDialogUnit } from "../../src/ui/opencode-status/opencode-status.states";
import { probe } from "../probe";

export const STATUS_PAYLOAD_KEY = "__status_payload__";

function record(value: string) {
  void Storage.setItem(STATUS_PAYLOAD_KEY, value);
}

export function HeapSnapshotFixture() {
  return (
    <View testID="fixture" class="self-start gap-3 p-4 bg-background text-foreground" style={{ width: HEAP_ROW_WIDTH }}>
      {heapSnapshotRows.map((row) => {
        const state = signal<HeapSnapshotState>(row.state);
        const wrote = probe(`write:${row.id}`);
        return (
          <HeapSnapshot
            testID={row.id}
            partIDs={heapPartIds(row.id)}
            state={state()}
            onWrite={() => {
              wrote();
              state.set({ kind: "writing" });
            }}
            onCopyPath={(path) => {
              probe(`copy-path:${row.id}`)();
              record(path);
            }}
          />
        );
      })}
    </View>
  );
}

export function HeapSnapshotLocalFixture() {
  return (
    <View testID="fixture" class="self-start gap-3 p-4 bg-background text-foreground" style={{ width: HEAP_ROW_WIDTH }}>
      <HeapSnapshot
        state={{ kind: "written", path: HEAP_SNAPSHOT_PATH }}
        desktopLocal
        onReveal={(path) => {
          probe("reveal")();
          record(path);
        }}
      />
    </View>
  );
}

function StatusFrame(props: { unit: StatusDialogUnit }) {
  const open = signal(true);
  const snapshot = signal<HeapSnapshotState>({ kind: "idle" });
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={STATUS_FRAME}>
      <OpenCodeStatusDialog
        open={open()}
        onOpenChange={(next) => {
          open.set(next);
          probe(next ? "open" : "close")();
        }}
        statusText={statusDialogStates[props.unit].text}
        onCopy={(text) => {
          probe("copy")();
          record(text);
        }}
        onDownload={(text) => {
          probe("download")();
          record(text);
        }}
        snapshot={snapshot()}
        onWriteSnapshot={() => {
          probe("write")();
          snapshot.set({ kind: "writing" });
        }}
        testIDs={ids}
      />
    </View>
  );
}

export function StatusDialogFixture() {
  return <StatusFrame unit="status-dialog" />;
}

export function StatusDialogEmptyFixture() {
  return <StatusFrame unit="status-dialog-empty" />;
}
