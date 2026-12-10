import { Text, View } from "nsh";

import { Button } from "../button";
import { Spinner } from "./spinner";
import type { HeapSnapshotState } from "./opencode-status.states";

export const heapSnapshotStrings = {
  action: "Save OpenCode memory snapshot",
  hint: "For memory reports. The file can hold API keys, prompts and file contents, so share it privately.",
  writing: "Writing the snapshot. OpenCode pauses until it's done.",
  written: (path: string) => `Saved to ${path}`,
  failed: "OpenCode couldn't write the snapshot.",
  reveal: "Show in folder",
  revealFailed: "Couldn't open the folder",
  copyPath: "Copy path",
  pathCopied: "Path copied",
  copyFailed: "Couldn't copy the path",
};

export type HeapSnapshotProps = {
  state: HeapSnapshotState;
  desktopLocal?: boolean;
  onWrite?: () => void;
  onReveal?: (path: string) => void;
  onCopyPath?: (path: string) => void;
  testID?: string;
  partIDs?: { status?: string; action?: string; path?: string };
};

function statusOf(state: HeapSnapshotState) {
  switch (state.kind) {
    case "idle":
      return heapSnapshotStrings.hint;
    case "writing":
      return heapSnapshotStrings.writing;
    case "written":
      return heapSnapshotStrings.written(state.path);
    case "failed":
      return heapSnapshotStrings.failed;
  }
}

function PathAction(props: { testID?: string; path: string; desktopLocal?: boolean; onReveal?: (path: string) => void; onCopyPath?: (path: string) => void }) {
  return props.desktopLocal ? (
    <Button testID={props.testID} variant="ghost" size="sm" label={heapSnapshotStrings.reveal} onPress={() => props.onReveal?.(props.path)} />
  ) : (
    <Button testID={props.testID} variant="ghost" size="sm" label={heapSnapshotStrings.copyPath} onPress={() => props.onCopyPath?.(props.path)} />
  );
}

export function HeapSnapshot(props: HeapSnapshotProps) {
  const status = () => statusOf(props.state);
  const written = () => (props.state.kind === "written" ? props.state.path : null);
  return (
    <View testID={props.testID} class="flex-row items-center gap-2">
      {props.state.kind === "writing" ? <Spinner class="text-muted-foreground" /> : null}
      <View
        testID={props.partIDs?.status}
        tooltip={
          <View class="max-w-80 rounded-md bg-popover px-2 py-1 text-popover-foreground">
            <Text class="text-[12px] leading-[16px]">{status()}</Text>
          </View>
        }
        class={`min-w-0 flex-1 truncate ${props.state.kind === "failed" ? "text-destructive" : "text-muted-foreground"}`}
      >
        <Text class="text-[12.5px] leading-[18px]">{status()}</Text>
      </View>
      {written() === null ? null : (
        <PathAction testID={props.partIDs?.path} path={written() ?? ""} desktopLocal={props.desktopLocal} onReveal={props.onReveal} onCopyPath={props.onCopyPath} />
      )}
      <Button testID={props.partIDs?.action} variant="outline" size="sm" label={heapSnapshotStrings.action} disabled={props.state.kind === "writing"} onPress={props.onWrite} />
    </View>
  );
}
