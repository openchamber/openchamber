import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import { loadBlocksOfFirstHistory } from "../../src/app/chat/page-load-blocks";
import { Button } from "../../src/ui/button";
import { replyUiBlockRenderer } from "../../src/ui/reply-ui-block-renderer";

const hasUiBlock = host.params.block === "true";
const opened = signal({ session: "ses_1", loaded: false });
const drawn = signal("nothing");

loadBlocksOfFirstHistory("ses_1", {
  opened,
  messages: () => [{ parts: [{ id: "prt_1", messageId: "msg_1", kind: "text", additions: 0, deletions: 0, hasDiff: false, hasUiBlock, size: 1, live: false }] }],
});

const readThenDraw = async () => {
  opened.set({ session: "ses_1", loaded: true });
  await Promise.resolve();
  await import("../../src/ui/reply-ui-block");
  drawn.set(replyUiBlockRenderer() ? "cards" : "source");
};

mount(() => (
  <View class="flex-1 bg-background">
    <Button testID="read" label="read" onPress={() => void readThenDraw()} />
    <Text>{drawn()}</Text>
  </View>
));
