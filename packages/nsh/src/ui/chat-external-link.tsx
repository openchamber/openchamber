import { cleanup, keymap, Text, View, context } from "nsh";
import type { JSX, PressEvent } from "nsh";

import { chatExternalLinkHref } from "@/components/chat/message/parts/chatExternalLinkHref";

import { openUrl } from "../host/open-url";
import { TooltipContent } from "./tooltip";

export const OpenChatLink = context<((url: string) => void) | null>(null);

export type ChatExternalLinkProps = {
  href: string;
  children?: JSX.Element;
  class?: string;
  title?: string;
  "aria-label"?: string;
  openChatLink?: (url: string) => void;
  testID?: string;
};

const isText = (node: JSX.Element): node is JSX.Element & (string | number) => Object(node) instanceof String || Object(node) instanceof Number;

const modified = (event: PressEvent) => event.modifiers.control || event.modifiers.alt || event.modifiers.shift || event.modifiers.platform;

const openOutside = (url: string) => {
  void openUrl(url).catch(() => {});
};

export function ChatExternalLink(props: ChatExternalLinkProps) {
  const chatLink = OpenChatLink();
  const openInNewWindow = () => {
    const href = chatExternalLinkHref(props.href);
    if (href) openOutside(href);
  };
  let releaseSpace: (() => void) | undefined;
  const leaveSpace = () => {
    releaseSpace?.();
    releaseSpace = undefined;
  };
  cleanup(leaveSpace);
  return () => (
    <View
      testID={props.testID}
      role={chatExternalLinkHref(props.href) ? "link" : undefined}
      accessibilityLabel={props["aria-label"]}
      tooltip={props.title ? <TooltipContent>{props.title}</TooltipContent> : undefined}
      onFocus={() => {
        leaveSpace();
        releaseSpace = keymap.bind("space", () => {}, { forFocus: true });
      }}
      onBlur={leaveSpace}
      onPress={(event) => {
        if (modified(event)) {
          openInNewWindow();
          return;
        }
        const open = props.openChatLink ?? chatLink;
        if (open) open(props.href);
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
