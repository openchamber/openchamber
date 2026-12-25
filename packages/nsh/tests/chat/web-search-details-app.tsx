import "../../src/host/install";

import { host, mount, View } from "nsh";
import { Transcript } from "openchamber-native";

import { TranscriptToolDetails } from "../../src/chat/TranscriptToolDetails";
import { initializeLocale } from "../../src/lib/i18n";

void initializeLocale();

Object.assign(Transcript, {
  toolState: () => JSON.stringify({ input: { query: "compare retry policies" } }),
  copyableToolOutput: () => String(host.params.output),
  hasCopyableToolOutput: () => true,
});

mount(() => (
  <View class="flex-1 bg-background">
    <TranscriptToolDetails
      sessionId="ses"
      directory="/work/app"
      row={{ kind: "tool", key: "search", turnId: "turn", depth: 0, partId: "search", tool: "websearch", status: "completed", duration: null, target: null, counts: null, hasDiff: false, expandable: true, open: true }}
    />
  </View>
));
