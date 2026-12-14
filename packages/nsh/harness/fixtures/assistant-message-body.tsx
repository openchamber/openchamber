import { host, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { AssistantMessageBody } from "../../src/ui/assistant-message-body";
import { assistantMessageBodyStates, assistantMessageProps, assistantSlice } from "../../src/ui/assistant-message-body.states";
import { probe } from "../probe";

export function AssistantMessageBodyFixture() {
  const { id, width, direction, options } = assistantMessageBodyStates.find(({ id }) => id === host.params.state) ?? assistantMessageBodyStates[0];
  const props = assistantMessageProps(options);
  useConfigStore.setState({ showMessageTTSButtons: false });
  useUIStore.setState({ showSplitAssistantMessageActions: options.split ?? false });
  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
      <View testID={`${id}-frame`} style={{ width, direction }}>
        <AssistantMessageBody {...props} testID={id} slice={assistantSlice(options)}
          chatSurfaceMode={options.surface} onCopyMessage={probe(`${id}:copy-message`)}
          onCopyTurn={async () => { probe(`${id}:copy-turn`)(); return true; }} onCopyLink={probe(`${id}:copy-link`)}
          onShowPopup={({ title }) => { probe(`${id}:popup:${title}`)(); }} />
      </View>
    </View>
  );
}
