import { signal, Text, View } from "nsh";

import { Button } from "../../src/ui/button";
import { MarkdownClipboard, MarkdownCode } from "../../src/ui/markdown-code";
import type { MarkdownCodePresentation } from "../../src/ui/markdown-code";
import { markdownCodeStates } from "../../src/ui/markdown-code.states";
import type { MarkdownCodeState } from "../../src/ui/markdown-code.states";
import { probe } from "../probe";

const presentationOf = (id: string, purpose: "copy" | "image" | undefined): MarkdownCodePresentation => ({
  directory: "/workspace/openchamber",
  fileNavigation: true,
  purpose,
  uiBlocks: false,
  svgFences: false,
  settledReply: null,
  onExportCode: (source, language) => probe(`${id}:onExportCode:${language}:${JSON.stringify(source)}`)(),
});

function CodeCase({ state }: { state: MarkdownCodeState }) {
  const shown = signal(true);
  const ready = signal(false);
  let finish: (() => void) | undefined;
  const { id, source, language, purpose } = state;
  const code = () => <MarkdownCode testID={id} className={language ? `language-${language}` : undefined}
    node={{ children: [{ type: "text", value: `${source}\n` }] }} presentation={presentationOf(id, purpose)}
    suggestion={state.suggestion ? { excerpt: null } : null} highlightedLines={state.highlightedLines} incomplete={state.incomplete} />;
  return (
    <View testID={`${id}-frame`} class="text-[14px] leading-[23px]" style={{ width: state.width, direction: state.direction }}>
      {state.clipboard === "deferred" ? <View class="flex-row gap-1">
        <Button testID={`${id}-unmount`} variant="ghost" size="xs" onPress={() => shown.set(!shown())}><Text>Toggle code</Text></Button>
        <Button testID={`${id}-resolve`} variant="ghost" size="xs" disabled={!ready()} onPress={() => {
          finish?.();
          finish = undefined;
          ready.set(false);
          queueMicrotask(probe(`${id}:resolved`));
        }}><Text>Resolve write</Text></Button>
      </View> : null}
      {state.clipboard ? <MarkdownClipboard.Provider value={{
        write: (value) => {
          probe(`${id}:write:${value}`)();
          if (state.clipboard === "failed") return Promise.resolve("failed");
          return new Promise((resolve) => { finish = () => resolve("written"); ready.set(true); });
        },
        scheduleReset: () => {
          probe(`${id}:reset-scheduled`)();
          return () => {};
        },
      }}>{() => shown() ? code() : null}</MarkdownClipboard.Provider> : code()}
    </View>
  );
}

export function MarkdownCodeFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {markdownCodeStates.map((state) => <CodeCase state={state} />)}
    </View>
  );
}
