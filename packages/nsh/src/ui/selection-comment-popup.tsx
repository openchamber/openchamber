import { keyboardFrame, Overlay, safeAreaInsets, signal, Text, View, windowSize } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { Button } from "nsh/base";

import { t } from "../lib/i18n";
import { FLOATING_SHADOW } from "./elevation";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";

const VIEWPORT_MARGIN = 8;
const GLASS = `bg-oc-glass-popover backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW}`;

export type SelectionCommentPopupProps = {
  anchor: { x: number; y: number };
  commentMode: boolean;
  commentInput: JSX.Element;
  highlightOverlay?: JSX.Element;
  menuRef?: ViewRef | ((node: ViewRef) => void);
  onComment: () => void;
  onPressOutside?: () => void;
  onPressHeld?: (held: boolean) => void;
  isMobile?: boolean;
  testID?: string;
};

function clampToViewport(start: number, size: number, viewport: number) {
  return Math.max(VIEWPORT_MARGIN, Math.min(start, viewport - size - VIEWPORT_MARGIN));
}

function CommentPill(props: Pick<SelectionCommentPopupProps, "testID" | "onComment" | "onPressHeld" | "isMobile">) {
  const label = () => t("chat.textSelection.actions.comment");
  const title = () => t("chat.textSelection.title.commentOnSelection");
  return (
    <View
      testID={props.testID ? `${props.testID}-pill` : undefined}
      class={`relative self-center flex-row items-center whitespace-nowrap rounded-full p-1 ${GLASS}`}
    >
      <Button
        testID={props.testID ? `${props.testID}-button` : undefined}
        role="button"
        accessibilityLabel={label()}
        accessibilityDescription={title()}
        tooltip={rowTooltip(title())}
        onPress={() => props.onComment()}
        onPressDown={() => props.onPressHeld?.(true)}
        onPressUp={() => props.onPressHeld?.(false)}
        class={`min-w-0 flex-row items-center rounded-full text-[14px] font-medium text-surface-elevated-foreground transition-colors duration-150 ${FOCUS_FILL} ${
          props.isMobile
            ? "gap-2 px-4 py-2 leading-[17.5px] active:bg-interactive-hover"
            : "px-3.5 py-1.5 leading-[20px] hover:bg-interactive-hover"
        }`}
      >
        {props.isMobile ? <Icon name="chat-1" class="size-4" testID={props.testID ? `${props.testID}-icon` : undefined} /> : null}
        <Text>{label()}</Text>
      </Button>
    </View>
  );
}

function MobilePopup(props: SelectionCommentPopupProps) {
  const insets = safeAreaInsets();
  return (
    <Overlay class="pointer-events-none absolute inset-0" onPressOutside={() => props.onPressOutside?.()}>
      {props.highlightOverlay}
      <View class="pointer-events-none absolute inset-x-0" style={{ bottom: keyboardFrame().height }}>
        <View
          ref={props.menuRef}
          testID={props.testID}
          class="pointer-events-auto mx-auto w-full max-w-[420px] px-3"
          style={{ paddingBottom: 8 + insets().bottom }}
        >
          {props.commentMode ? props.commentInput : <CommentPill {...props} />}
        </View>
      </View>
    </Overlay>
  );
}

function DesktopPopup(props: SelectionCommentPopupProps) {
  const measured = signal({ width: 0, height: 0 });
  const position = () => {
    const viewport = windowSize();
    const { width, height } = measured();
    const left = props.anchor.x - width / 2;
    const top = props.anchor.y - height;
    return props.commentMode
      ? {
          left: clampToViewport(left, width, viewport.width),
          top: clampToViewport(top, height, viewport.height),
          width: Math.min(420, viewport.width * 0.8),
        }
      : { left, top };
  };
  return (
    <Overlay class="pointer-events-none absolute inset-0" onPressOutside={() => props.onPressOutside?.()}>
      {props.highlightOverlay}
      <View
        ref={props.menuRef}
        testID={props.testID}
        class="pointer-events-auto absolute"
        onLayout={({ bounds: { size } }) => {
          if (size.width !== measured().width || size.height !== measured().height) measured.set(size);
        }}
        style={position()}
      >
        {props.commentMode ? props.commentInput : <CommentPill {...props} />}
      </View>
    </Overlay>
  );
}

export function SelectionCommentPopup(props: SelectionCommentPopupProps) {
  return () => (props.isMobile ? <MobilePopup {...props} /> : <DesktopPopup {...props} />);
}
