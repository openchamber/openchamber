import "../../src/host/install";

import { host, mount, signal, View } from "nsh";

import { Button } from "../../src/ui/button";
import { ReplyUiBlock } from "../../src/ui/reply-ui-block";

const code = 'root = Stack([more, card])\ncard = Card("Plan", [go])\nmore = Details("More", [inside])\ninside = Text("The small print")\ngo = Button("Go", "primary", "Plan")';

const labeled = host.params.labeled === "true";

mount(() => {
  const ended = signal(false);
  const open = signal(true);
  return (
    <View class="flex-1 bg-background">
      <Button testID="end" label="end" onPress={() => ended.set(true)} />
      <Button testID="close" label="close" onPress={() => { open.set(false); ended.set(false); }} />
      <Button testID="open" label="open" onPress={() => open.set(true)} />
      <If when={open()}>
        <ReplyUiBlock
          code={labeled ? `\nopenui-lang\n# a plan\n${code}` : code}
          complete
          directory="/work/alpha"
          sessionId="ses_1"
          reply={ended() ? { sessionId: "ses_1", messageId: "msg_1" } : null}
          sendUiBlockReplyAnswer={async () => undefined}
        />
      </If>
    </View>
  );
});
