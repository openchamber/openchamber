import { effect, host, platform, signal, View } from "nsh";

import { Button } from "../../src/ui/button";
import { ShellToolPartContent } from "../../src/ui/shell-tool-part-content";
import { shellFixtureDirectory, shellFixturePart, shellFixtureTracked, shellFixtureOutput, shellToolPartContentStates } from "../../src/ui/shell-tool-part-content.states";
import type { ShellToolFixtureState } from "../../src/ui/shell-tool-part-content.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function ShellCase({ state }: { state: ShellToolFixtureState }) {
  const { id, phase, width, direction } = state;
  const part = signal(shellFixturePart(state));
  const expanded = signal(state.expanded);
  const stopping = signal(phase === "stopping");
  const output = signal("");
  const running = shellFixtureTracked(state);
  let settle: (() => void) | undefined;
  effect(() => {
    if (!expanded() || !running || part().state.status !== "running") return;
    probe(`${id}:read:${running.id}:${running.directory}`)();
    output.set(shellFixtureOutput);
  });
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <ShellToolPartContent
        testID={id}
        part={part()}
        isExpanded={expanded()}
        onToggle={(toolId: string) => { expanded.set(!expanded()); probe(`${id}:toggle:${toolId}`)(); }}
        isMobile={false}
        alwaysShowActions
        animateTailText={false}
        sessionDirectory={shellFixtureDirectory}
        running={part().state.status === "running" ? running : undefined}
        liveOutput={output()}
        stopping={stopping()}
        stopForegroundShell={async (input) => {
          stopping.set(true);
          probe(`${id}:move:${input.sessionID}:${input.sessionDirectory}`)();
          try {
            if (phase === "move-fails") throw new Error("offline");
            await new Promise<void>((resolve) => { settle = resolve; });
            probe(`${id}:stop:${JSON.stringify(input)}`)();
            if (phase === "stop-fails") throw new Error("offline");
          } catch (error) {
            stopping.set(false);
            throw error;
          }
        }}
      />
      {phase === "running" || phase === "stop-fails" ? (
        <View class="flex-row flex-wrap items-center">
          <Button testID={`${id}-settle`} size="xs" variant="ghost" label="Finish command update" onPress={() => settle?.()} />
          {phase === "running" ? (
            <Button testID={`${id}-complete`} size="xs" variant="ghost" label="Complete command" onPress={() => part.set(shellFixturePart({ ...state, phase: "completed" }))} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function ShellToolPartContentFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {shellToolPartContentStates.map((state) => <ShellCase state={state} />)}
      <Toaster />
    </View>
  );
}
