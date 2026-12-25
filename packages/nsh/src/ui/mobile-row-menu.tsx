import { signal } from "nsh";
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

  return (
    <ContextMenu
      triggerTestID={props.testID}
      disabled={props.disabled}
      open={open()}
      onOpenChange={open.set}
      trigger={props.children}
    >
      {props.menu}
    </ContextMenu>
  );
}
