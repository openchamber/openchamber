import { host, mount, signal, Storage, Text, View } from "nsh";

import "../../src/host/install";
import { Button } from "../../src/ui/button";
import { SimpleMarkdownRenderer } from "../../src/ui/markdown-renderer";
import { PlanView } from "../../src/ui/plan-view";

const target = { projectRef: { id: "p", path: "/repo" }, planId: "plan" };
const document = { status: "ready", key: "p:plan", raw: "# Plan\n\nFirst step", path: null } as const;
const external = "# Updated plan\n\nAgent rewrote the step";

function App() {
  const open = signal(false);
  const reads = signal(0);
  const holdRead = host.params.holdRead === "true";
  let onDisk: string = document.raw;
  let changed: (() => void) | undefined;
  let finishRead: ((raw: string) => void) | undefined;
  let finishSave: (() => void) | undefined;

  return (
    <View class="h-[540px] w-[550px] bg-background">
      <SimpleMarkdownRenderer content="Markdown renderer ready" isMobileSurfaceRuntime={false} />
      <View class="flex-row gap-1">
        <Button label="Open plan" onPress={() => open.set(true)} />
        <Button label="Read from disk" onPress={() => changed?.()} />
        <Button label="Edit file" onPress={() => {
          onDisk = external;
          finishRead?.(onDisk);
        }} />
        <Button label="Resolve save" onPress={() => finishSave?.()} />
      </View>
      <Text>{`Reads: ${reads()}`}</Text>
      <View class="min-h-0 flex-1">
        {open() ? <PlanView testID="plan" savedProjectPlan={target} visible pollIntervalMs={holdRead ? 60_000 : 50} document={document}
          parsePlanMarkdown={(raw) => ({ title: raw.split("\n")[0].slice(2), body: raw.replace(/^# .+\n*/, "") })}
          subscribeChanges={(onChange) => {
            changed = onChange;
            return () => { changed = undefined; };
          }}
          readDocument={() => holdRead ? new Promise((resolve) => {
            finishRead = resolve;
            reads.update((count) => count + 1);
          }) : Promise.resolve(onDisk)}
          savePlan={async (_target, raw) => {
            const pending = new Promise<void>((resolve) => { finishSave = resolve; });
            await Storage.setItem("lastSave", raw);
            await pending;
          }} /> : null}
      </View>
    </View>
  );
}

mount(App);
