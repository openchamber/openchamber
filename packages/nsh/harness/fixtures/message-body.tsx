import { host, signal, View } from "nsh";

import { contextPartClipsWhenCollapsed, contextPartsPastCollapse } from "@/components/chat/message/partUtils";
import { readContextPart } from "@/lib/messages/contextParts";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import MessageBody from "../../src/ui/message-body";
import { messageBodyStateOf } from "../../src/ui/message-body.states";
import { probe } from "../probe";

export function MessageBodyFixture() {
  const state = messageBodyStateOf(String(host.params.state ?? ""));
  const translated = state.direction === "rtl";
  const ready = signal(!translated);
  if (translated) void showLocale("ar").then(() => ready.set(true));
  useUIStore.setState({
    collapsibleUserMessages: true,
    customProviderIcons: state.scenario === "provider-icon" ? { sharellm: "server" } : {},
  });
  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
      <View testID={state.props.isUser ? undefined : state.id} style={{ width: state.width, direction: state.direction }}>
        {ready() ? (
          <MessageBody
            {...state.props}
            extraActions={undefined}
            userBody={{ testID: state.id, readContextPart, contextPartsPastCollapse, contextPartClipsWhenCollapsed }}
            assistantBody={{ testID: state.id }}
            onCopyMessage={probe(`${state.id}:copy`)}
            onRevert={state.props.onRevert ? probe(`${state.id}:revert`) : undefined}
            onSaveAsSnippet={probe(`${state.id}:snippet`)}
          />
        ) : null}
      </View>
    </View>
  );
}
