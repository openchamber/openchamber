import "../../src/host/install";

import { host, mount, View } from "nsh";
import { Transcript } from "openchamber-native";

import type { GuestToolRule } from "@/lib/guests/tool-presentation";

import { ReplyLinks } from "../../src/chat/reply-links";
import { ToolRow } from "../../src/chat/TranscriptToolRow";
import { initializeLocale } from "../../src/lib/i18n";
import { bridgeSync } from "../../src/state/sync-bridge";

void initializeLocale();
bridgeSync({ directory: () => "/work/app", sessions: () => ({ entries: [] }), live: () => ({ loaded: true, items: [] }), load: async () => {} });

const shared = { guestId: "lab-board", wildcard: false, linkSettings: {} };
const rules: GuestToolRule[] = [
  { ...shared, match: "lab_ticket", prefix: "lab_ticket", name: "Ticket", icon: "bug", title: "Ticket {input.id}", subtitle: "{output.owner}", output: "card", card: { label: "{output.id}", title: "{output.title}" } },
  { ...shared, match: "lab_checks", prefix: "lab_checks", name: "Checks", output: "table", columns: ["check", "state"] },
];
const tool = String(host.params.tool);

Object.assign(Transcript, {
  toolState: () => JSON.stringify(host.params.state),
  copyableToolOutput: () => String(host.params.output),
  hasCopyableToolOutput: () => true,
});

mount(() => (
  <View class="flex-1 bg-background">
    <ReplyLinks.Provider value={{ press: () => {}, directory: () => "/work/app", namesItself: () => false, guestToolRules: () => rules }}>
      <ToolRow
        directory={() => "/work/app"}
        onToggle={() => {}}
        row={() => ({ kind: "tool", key: "call", turnId: "turn", messageId: "msg", depth: 0, partId: "call", tool, status: "completed", duration: null, target: null, counts: null, hasDiff: false, expandable: true, open: true })}
      />
    </ReplyLinks.Provider>
  </View>
));
