import { cleanup, effect, signal, Text, View } from "nsh";
import { Perf } from "openchamber-native";

import type { TranscriptSource } from "../sources/transcript-source";
import { Sidebar } from "../layout/Sidebar";
import { createSessionsStore } from "../stores/sessions";
import { createTranscriptStore } from "../stores/transcript";
import { Composer } from "../ui/composer/Composer";
import { createComposerTailInset } from "./composer-presentation";
import { Transcript } from "./Transcript";

const STREAM_PROMPT = "Explain the next part in depth.";

export function ChatScreen(props: { source: TranscriptSource; onSelection?: (text: string) => void }) {
  const composerExpanded = signal(false);
  const composerTail = createComposerTailInset({ expanded: composerExpanded });
  const transcript = createTranscriptStore(props.source);
  const sessions = createSessionsStore();
  const now = Date.now();
  transcript.load();
  for (const turnId of transcript.turnIds().slice(-2)) transcript.openTurn(turnId);
  const session = transcript.session();
  if (session) sessions.show(session, now);
  effect(() => {
    const id = transcript.session()?.id;
    if (id) sessions.setBusy(id, transcript.busy());
  });
  cleanup(() => transcript.dispose());

  if (props.onSelection) {
    const report = props.onSelection;
    effect(() => report(transcript.selection()));
  }

  const flags = Perf.flags();
  Perf.watchCommands((command) => {
    if (command === "send") transcript.send(transcript.session()?.id ?? "", { text: STREAM_PROMPT, attachments: [] });
    else if (command === "end") transcript.scrollToEnd();
    else if (command.startsWith("row ")) transcript.scrollToRow(Number(command.slice(4)));
    else if (command === "tall") {
      const rows = transcript.rows();
      const index = rows.findIndex((row, at) => at > rows.length / 2 && row.kind === "text" && row.depth === 0);
      if (index >= 0) transcript.scrollToRow(index);
    }
    Perf.log(`command ${command}`);
  });
  if (flags.marks) Perf.log(`mounted rows=${transcript.rows().length}`);
  if (flags.autoSendMs != null) {
    const timer = setTimeout(() => transcript.send(transcript.session()?.id ?? "", { text: STREAM_PROMPT, attachments: [] }), flags.autoSendMs);
    cleanup(() => clearTimeout(timer));
  }
  if (flags.marks) {
    effect(() => {
      if (!transcript.busy()) Perf.log("idle");
      else Perf.log("busy");
    });
  }

  return (
    <View class="flex-1 flex-row bg-background">
      <Sidebar store={sessions} project="openchamber" now={now} />
      <View class="flex-1">
        <View class="h-12 flex-row items-center border-b border-border px-4">
          <Text class="text-[14px] font-medium text-foreground whitespace-nowrap">{transcript.session()?.title ?? ""}</Text>
        </View>
        <View class="flex-1">
          <View class="flex-1" accessibilityElementsHidden={composerExpanded()}>
            <Transcript store={transcript} tailReserve={composerTail.tailInset()} />
          </View>
          <View
            class={`absolute bottom-0 inset-x-0 items-center px-6 pb-4 ${composerExpanded() ? "top-0 bg-background pt-4" : ""}`}
            onLayout={composerTail.onLayout}
          >
            <Composer
              sendDisabled={transcript.busy()}
              onExpandedChange={(expanded) => composerExpanded.set(expanded)}
              onSend={({ text, attachments }) => void transcript.send(transcript.session()?.id ?? "", { text, attachments })}
            />
            <Text class="text-[12.5px] text-muted-foreground">
              {transcript.busy() ? "Working" : "perf/agent-20tools-300cps"}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}
