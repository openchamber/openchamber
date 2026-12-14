import { View } from "nsh";

import { ArchiveArtifact } from "../../src/ui/archive-artifact";
import type { UnzipSync } from "../../src/ui/archive-artifact";
import { archiveArtifactStates, archiveFileBytes } from "../../src/ui/archive-artifact.states";
import type { ArchiveArtifactState } from "../../src/ui/archive-artifact.states";
import { probe } from "../probe";

const archives = new Map<Uint8Array, ArchiveArtifactState>();

const fixtureUnzip: UnzipSync = (data, { filter }) => {
  const files = archives.get(data)?.files ?? [];
  const result: Record<string, Uint8Array> = {};
  for (const file of files) {
    const bytes = archiveFileBytes(file);
    if (filter({ name: file.name, originalSize: bytes.length })) result[file.name] = bytes;
  }
  return result;
};

const loaderOf = (state: ArchiveArtifactState) => async () => {
  if (state.load === "loading") return new Promise<Uint8Array<ArrayBuffer>>(() => undefined);
  if (state.load === "failed") throw new Error("unreadable");
  const data = new Uint8Array(new ArrayBuffer(4));
  archives.set(data, state);
  return data;
};

export function ArchiveArtifactFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {archiveArtifactStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
          <ArchiveArtifact
            testID={state.id}
            {...state.props}
            loadBytes={loaderOf(state)}
            unzipSync={fixtureUnzip}
            downloadEntry={(fileName) => probe(`${state.id}:download:${fileName}`)()}
          />
        </View>
      ))}
    </View>
  );
}
