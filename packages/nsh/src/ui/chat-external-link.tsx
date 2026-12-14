import { openUrl, Text, View } from "nsh";
import type { JSX, PressEvent } from "nsh";

import { TooltipContent } from "./tooltip";

export type ChatExternalLinkProps = {
  href: string;
  children?: JSX.Element;
  class?: string;
  title?: string;
  "aria-label"?: string;
  chatExternalLinkHref?: string;
  openChatLink?: (url: string) => void;
  testID?: string;
};

const isText = (node: JSX.Element): node is JSX.Element & (string | number) => Object(node) instanceof String || Object(node) instanceof Number;

const modified = (event: PressEvent) => event.modifiers.control || event.modifiers.alt || event.modifiers.shift || event.modifiers.platform;

const openOutside = (url: string) => {
  void openUrl(url).catch(() => {});
};

export function ChatExternalLink(props: ChatExternalLinkProps) {
  const openInNewWindow = () => {
    if (props.chatExternalLinkHref) openOutside(props.chatExternalLinkHref);
  };
  return () => (
    <View
      testID={props.testID}
      role={props.chatExternalLinkHref ? "link" : undefined}
      accessibilityLabel={props["aria-label"]}
      tooltip={props.title ? <TooltipContent>{props.title}</TooltipContent> : undefined}
      onPress={(event) => {
        if (modified(event)) {
          openInNewWindow();
          return;
        }
        if (props.openChatLink) props.openChatLink(props.href);
        else openOutside(props.href);
      }}
      onMouseUp={(event) => {
        if (event.button === "middle") openInNewWindow();
      }}
      class={props.class}
    >
      {isText(props.children) ? <Text>{String(props.children)}</Text> : props.children}
    </View>
  );
}
