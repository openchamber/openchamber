import { cleanup, Clipboard, effect, inputModality, keymap, platform, signal, Text, UrlScheme, View } from "nsh";
import type { Point } from "nsh";

import { sessionLinkForNotification } from "../desktop/links";
import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

export type CopyMessageLinkButtonProps = {
  onCopyLink: () => void;
  testID?: string;
};

export async function copyMessageLink(sessionId: string, messageId: string) {
  try {
    const address = platform.os === "web" ? UrlScheme.url() : null;
    const page = address ? new URL(address) : null;
    const link = page && (page.protocol === "http:" || page.protocol === "https:")
      ? new URL(page.pathname, page.origin)
      : null;
    link?.searchParams.set("session", sessionId);
    link?.searchParams.set("message", messageId);
    const status = await Clipboard.writeText(link?.href ?? sessionLinkForNotification({ sessionId, messageId }));
    if (status !== "failed") {
      toast.success(t("chat.messageBody.toast.linkCopied"));
      return;
    }
  } catch (error) {
    console.error("[chat] failed to copy message link", error);
  }
  toast.error(t("chat.messageBody.toast.linkCopyFailed"));
}

export function CopyMessageLinkButton(props: CopyMessageLinkButtonProps) {
  const label = () => t("chat.messageBody.actions.copyLink");
  const tooltip = signal<"hover" | "focus" | "long-press" | null>(null);
  let touchStart: (Point & { identifier: number }) | undefined;
  let suppressPress = false;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  const close = () => tooltip.set(null);
  const cancelHold = () => {
    touchStart = undefined;
    clearTimeout(holdTimer);
  };
  const endTouch = () => {
    cancelHold();
    if (!suppressPress) return;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      suppressPress = false;
      close();
    }, 1600);
  };
  cleanup(() => {
    cancelHold();
    clearTimeout(closeTimer);
  });
  effect(() => {
    if (tooltip() !== null) return keymap.bind("escape", close, { when: "always" });
  });

  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={label()}
      class="size-6 shrink-0 items-center justify-center rounded-[7px] bg-transparent text-muted-foreground transition-colors duration-150 ease-out hover:text-foreground focus-visible:bg-interactive-hover"
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          sideOffset={6}
          open={tooltip() !== null}
          onOpenChange={(open) => {
            if (tooltip() === null || tooltip() === "hover") {
              tooltip.set(open ? "hover" : null);
            }
          }}
        >
          <Text>{label()}</Text>
        </TooltipContent>
      }
      onFocus={() => {
        if (inputModality() !== "pointer") tooltip.set("focus");
      }}
      onBlur={() => {
        if (tooltip() === "focus") close();
      }}
      onTouchStart={(event) => {
        event.stopPropagation();
        suppressPress = false;
        cancelHold();
        clearTimeout(closeTimer);
        close();
        if (event.pointerType === "mouse") return;
        touchStart = { identifier: event.identifier, x: event.pageX, y: event.pageY };
        holdTimer = setTimeout(() => {
          suppressPress = true;
          tooltip.set("long-press");
        }, 600);
      }}
      onTouchMove={(event) => {
        if (touchStart?.identifier !== event.identifier) return;
        if (Math.abs(event.pageX - touchStart.x) > 10 || Math.abs(event.pageY - touchStart.y) > 10) cancelHold();
      }}
      onTouchEnd={endTouch}
      onTouchCancel={endTouch}
      onPress={(event) => {
        if (suppressPress && event.clickCount !== 0) return;
        close();
        props.onCopyLink();
      }}
    >
      <View accessibilityElementsHidden class="pointer-events-none">
        <Icon testID={props.testID ? `${props.testID}-icon` : undefined} name="link" class="size-4" />
      </View>
    </View>
  );
}
