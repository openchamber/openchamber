import { host, platform, Text, View } from "nsh";

import { ChatExternalLink } from "../../src/ui/chat-external-link";
import { CHAT_EXTERNAL_LINK_CLASSES, CHAT_EXTERNAL_LINK_ROW, chatExternalLinkStates } from "../../src/ui/chat-external-link.states";
import { Icon } from "../../src/ui/icon";
import { probe } from "../probe";

export function ChatExternalLinkFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased text-[13px] leading-[19.5px]">
      {chatExternalLinkStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="flex-col" style={{ width, direction }}>
          <ChatExternalLink
            testID={id}
            href={props.href}
            chatExternalLinkHref={props.href.startsWith("javascript:") ? undefined : props.href}
            openChatLink={(url) => probe(`${id}:open:${url}`)()}
            title={props.title}
            aria-label={props.ariaLabel}
            class={props.row ? CHAT_EXTERNAL_LINK_ROW.nsh : CHAT_EXTERNAL_LINK_CLASSES.nsh}
          >
            {props.row ? (
              <>
                <Icon name="search" class="size-3.5 shrink-0 text-muted-foreground" />
                <Text testID={`${id}-text`} class="min-w-0 shrink truncate">{props.text}</Text>
              </>
            ) : (
              props.text
            )}
          </ChatExternalLink>
        </View>
      ))}
    </View>
  );
}
