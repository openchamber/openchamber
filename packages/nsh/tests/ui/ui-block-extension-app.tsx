import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { NO_EXTENSION_BLOCKS } from "@/components/chat/uiBlocks/catalog";
import { Button } from "../../src/ui/button";
import type { ExtensionBlockPaneProps } from "../../src/ui/extension-block-frame";
import { UiBlock } from "../../src/ui/ui-block";

let opened = 0;

function Pane(props: ExtensionBlockPaneProps) {
  opened += 1;
  const page = opened;
  return (
    <View>
      <Text>{`page ${page} of ${props.guestId} on ${props.nodeId ?? "this machine"}`}</Text>
      <Text>{`given ${props.block.call.args.item}, answered ${props.block.call.answered ?? "nothing"}`}</Text>
      <Button testID="pane-answer" label="Pick" onPress={() => void props.block.answer("Picked")} />
    </View>
  );
}

const blocks = new Map([["Ticket", {
  name: "Ticket", description: "A ticket", entry: "ticket.html", guestId: "desk", nodeId: "a1b2c3d4e5f6", args: ["item"], answers: true,
}]]);

mount(() => {
  const known = signal(false);
  const item = signal("42");
  const sent = signal("");
  return (
    <View class="flex-1 bg-background">
      <Button testID="read" label="read" onPress={() => known.set(true)} />
      <Button testID="change" label="change" onPress={() => item.set("43")} />
      <UiBlock
        testID="block"
        source={`root = Stack([ticket])\nticket = Ticket("${item()}")`}
        complete
        host={{ kind: "reply", answered: null, submit: (_answer, text) => { sent.set(text); return Promise.resolve(); } }}
        extensionBlocks={known() ? blocks : NO_EXTENSION_BLOCKS}
        unreadExtensions={known() ? null : "Loading"}
        renderBlockPane={Pane}
      />
      <Text>{`sent ${sent()}`}</Text>
    </View>
  );
});
