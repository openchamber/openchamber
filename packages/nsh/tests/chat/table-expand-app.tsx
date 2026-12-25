import "../../src/host/install";

import { host, mount, signal, View } from "nsh";
import { Transcript } from "openchamber-native";

import { ChatPartText } from "../../src/chat/part-text";

Transcript.openFixture("tests/fixtures/transcript-table");
const keys = signal<string[]>([]);

mount(() => (
  <View class="flex-1 items-center bg-background">
    <View testID="column" style={{ width: 720 }}>
      <ChatPartText
        partId="part-table"
        variant="assistant"
        tableExpansion={{
          width: () => Number(host.params.room),
          keys,
          set: (_partId, key, expanded) => keys.set(expanded ? [key] : []),
        }}
      />
    </View>
  </View>
));
