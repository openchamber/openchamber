import "../../src/host/install";

import { host, mount, signal, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { followInterfaceScale } from "../../src/app/interface-scale";
import { ChatPartText } from "../../src/chat/part-text";
import { initializeLocale } from "../../src/lib/i18n";
import { fixtureSource } from "../../src/sources/transcript-source";
import { Button } from "../../src/ui/button";

void initializeLocale();
followInterfaceScale();

const recorded = fixtureSource({ dir: String(host.params.fixtures) });
recorded.open();
// The recorded reply with the table of cases before and after the fix.
const partId = "msg_25d1e01610017NDF0j9cdllrUt:text:0";
const column = signal(1000);
const expanded = signal<string[]>([]);

mount(() => (
  <View class="flex-1 bg-background">
    <Button testID="size-130" label="130" onPress={() => useUIStore.getState().setFontSize(130)} />
    <Button testID="size-100" label="100" onPress={() => useUIStore.getState().setFontSize(100)} />
    <Button testID="narrow" label="Narrow" onPress={() => column.set(400)} />
    <Button testID="wide" label="Wide" onPress={() => column.set(1000)} />
    <View testID="column" style={{ width: column() }}>
      <ChatPartText
        partId={partId}
        variant="assistant"
        tableExpansion={{
          width: () => 1100,
          keys: () => expanded(),
          set: (_part, key, open) => expanded.set(open ? [key] : []),
        }}
      />
    </View>
  </View>
));
