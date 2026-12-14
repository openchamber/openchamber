import { cleanup, host, platform, signal, View } from "nsh";

import { RowsSnapshot } from "../../src/ui/rows-snapshot";
import { emptyRows, equivalentRows, initialRows, rowsSnapshotReferences, rowsSnapshotStates } from "../../src/ui/rows-snapshot.states";
import { probe } from "../probe";

function RowsSnapshotLifecycle() {
  const makeCallback = (name: string) =>
    (previous: typeof initialRows, next: typeof initialRows) => {
      probe(`${name}:${rowsSnapshotReferences.get(previous)}→${rowsSnapshotReferences.get(next)}`)();
    };
  const primary = makeCallback("primary");
  const replacement = makeCallback("replacement");
  const rows = signal(initialRows);
  const useReplacement = signal(false);
  const mounted = signal(true);

  cleanup(host.on("rows-snapshot:update", (update) => {
    switch (update) {
      case "same": rows.set(rows()); break;
      case "equivalent": rows.set(equivalentRows); break;
      case "empty": rows.set(emptyRows); break;
      case "initial": rows.set(initialRows); break;
      case "replace-callback": useReplacement.set(true); break;
      case "mount": mounted.set(true); break;
      case "unmount": mounted.set(false); break;
    }
  }));

  return (
    <If when={mounted()}>
      <RowsSnapshot rows={rows()} onBeforeChange={useReplacement() ? replacement : primary} />
    </If>
  );
}

export function RowsSnapshotFixture() {
  const interactive = host.params.interactive === "1";
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {rowsSnapshotStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, height: 8, direction }}>
          {interactive && id === "rows-snapshot-base"
            ? <RowsSnapshotLifecycle />
            : <RowsSnapshot rows={props.rows} onBeforeChange={probe(`${id}:change`)} />}
        </View>
      ))}
    </View>
  );
}
