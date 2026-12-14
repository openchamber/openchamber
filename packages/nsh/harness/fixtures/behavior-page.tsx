import { host, signal, View } from "nsh";
import { z } from "zod";

import { BehaviorPage } from "../../src/ui/behavior-page";
import type { BehaviorAgentsMdRequest, BehaviorApiBody, BehaviorApiResponse } from "../../src/ui/behavior-page";
import { Button } from "../../src/ui/button";
import { agentsMdBody, behaviorPageSettings, behaviorPageStates, presetExamples, PROMPT } from "../../src/ui/behavior-page.states";
import type { BehaviorPageState } from "../../src/ui/behavior-page.states";
import { probe } from "../probe";

const contentSchema = z.object({ content: z.string(), expectedContent: z.string().nullable() });
const respond = (status: number, body: BehaviorApiBody): BehaviorApiResponse => ({
  ok: status >= 200 && status < 300, status, json: async () => body,
});

function Frame({ state }: { state: BehaviorPageState }) {
  const id = state.id;
  let readCount = 0;
  let disk = state.agentsMd;
  let finishWrite: (() => void) | null = null;
  let finishSettings: (() => void) | null = null;
  let refresh: (() => void) | null = null;
  const request = async (input: BehaviorAgentsMdRequest): Promise<BehaviorApiResponse> => {
    if (input.method === "PUT") {
      const body = contentSchema.parse(JSON.parse(input.body));
      probe(`agents-md:${id}:${JSON.stringify(body)}`)();
      const path = "path" in disk ? disk.path : "/test/AGENTS.md";
      if (state.conflict || body.expectedContent !== (disk.kind === "file" ? disk.content : null)) return respond(409, { error: "Changed elsewhere" });
      if (state.slowSave) await new Promise<void>((resolve) => { finishWrite = resolve; });
      disk = { kind: "file", path, content: body.content };
      return respond(200, { success: true });
    }
    readCount += 1;
    probe(`read:${id}:${readCount}`)();
    if (state.retrySucceeds && readCount > 1) disk = { kind: "file", path: "/test/AGENTS.md", content: PROMPT };
    if (disk.kind === "pending") return new Promise(() => undefined);
    return respond(disk.kind === "error" ? disk.status : 200, agentsMdBody(disk));
  };
  return (
    <>
      {state.slowSave ? (
        <View class="flex-row flex-wrap gap-1">
          <Button testID="behavior-blur" variant="outline" size="sm" label="Blur" onPress={() => {}} />
          <Button testID="behavior-finish-write" variant="outline" size="sm" label="Finish file write" onPress={() => finishWrite?.()} />
          <Button testID="behavior-finish-settings" variant="outline" size="sm" label="Finish settings write" onPress={() => finishSettings?.()} />
          <Button testID="behavior-external-edit" variant="outline" size="sm" label="External edit" onPress={() => {
            disk = { kind: "file", path: "/test/AGENTS.md", content: "edited elsewhere\n" };
            refresh?.();
          }} />
        </View>
      ) : null}
      <View testID={`${id}-frame`} style={{ width: state.width, direction: state.direction }}>
        <BehaviorPage testID={id} requestAgentsMd={request}
          watchAgentsMdFocus={(callback) => { refresh = callback; return () => { refresh = null; }; }}
          loadResponseStyleSettings={async () => state.settings ?? behaviorPageSettings}
          writeBehaviorSettings={async (changes) => {
            probe(`settings:${id}:${JSON.stringify(changes)}`)();
            if (state.slowSave) await new Promise<void>((resolve) => { finishSettings = resolve; });
            return { ok: true };
          }}
          presetInstructions={(preset) => presetExamples[preset]} />
      </View>
    </>
  );
}

export function BehaviorPageFixture() {
  const state = signal(behaviorPageStates.find((item) => item.id === host.params.only) ?? behaviorPageStates[0]);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {host.params.only ? null : (
        <View class="max-w-[640px] flex-row flex-wrap gap-1">
          {behaviorPageStates.map((item) => <Button testID={`case-${item.id}`} variant="outline" size="sm" label={item.id.slice("behavior-page-".length)} onPress={() => state.set(item)} />)}
        </View>
      )}
      {behaviorPageStates.map((item) => state() === item ? <Frame state={item} /> : null)}
    </View>
  );
}
