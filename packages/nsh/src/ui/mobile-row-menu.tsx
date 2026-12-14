import { cleanup, keymap, platform, signal, View } from "nsh";
import type { JSX } from "nsh";

import { ContextMenu } from "./context-menu";

export type MobileRowMenuProps = {
  disabled?: boolean;
  menu: JSX.Element;
  children: JSX.Element;
  defaultOpen?: boolean;
  testID?: string;
};

export function MobileRowMenu(props: MobileRowMenuProps) {
  const open = signal(props.defaultOpen ?? false);
  const needsShortcut = platform.os === "macos" || platform.os === "windows";
  let unbind: (() => void) | undefined;
  const release = () => {
    unbind?.();
    unbind = undefined;
  };
  cleanup(release);

  return (
    <ContextMenu
      triggerTestID={props.testID}
      disabled={props.disabled}
      open={open()}
      onOpenChange={open.set}
      trigger={needsShortcut ? (
        <View
          onFocusIn={() => {
            release();
            unbind = keymap.bind("shift+f10", () => {
              if (!props.disabled) open.set(true);
            }, { forFocus: true });
          }}
          onFocusOut={release}
        >
          {props.children}
        </View>
      ) : props.children}
    >
      {props.menu}
    </ContextMenu>
  );
}
