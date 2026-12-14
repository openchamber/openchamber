import { host, platform, signal, View } from "nsh";

import { WalkthroughHunkRun } from "../../src/ui/walkthrough-hunk-run";
import { walkthroughHunkRunStates } from "../../src/ui/walkthrough-hunk-run.states";
import { walkthroughHunkRunFileDiffs } from "../../units/walkthrough-hunk-run/file-diffs";
import { probe } from "../probe";

export function WalkthroughHunkRunFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const omitPreparedDiff = host.params.omitPreparedDiff === "true";
  const rekey = host.params.rekey === "true";

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {walkthroughHunkRunStates.map(({ id, width, direction, props }) => {
        const runKey = signal(props.runKey);
        return (
          <View testID={id} style={{ width, direction }}>
            <WalkthroughHunkRun
              {...props}
              runKey={runKey()}
              fileDiff={omitPreparedDiff ? undefined : walkthroughHunkRunFileDiffs.get(id)}
              registerFindViewerRef={(key, handle) => {
                probe(`${id}:${handle ? "attached" : "detached"}:${key}`)();
                if (!handle) return;
                const result = handle.scrollToLine({ lineNumber: 0, side: "additions" });
                probe(`${id}:invalid-line:${result}`)();
                if (rekey && key === props.runKey) queueMicrotask(() => runKey.set(`${key}:updated`));
              }}
              onFindWordRequest={(key, request) => {
                probe(`${id}:find:${key}:${JSON.stringify(request)}`)();
              }}
            />
          </View>
        );
      })}
    </View>
  );
}
