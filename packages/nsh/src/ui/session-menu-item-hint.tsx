import { Text } from "nsh";
import type { JSX } from "nsh";
import { Tooltip } from "./tooltip";

export type SessionMenuItemHintProps = {
  hint: string;
  children: JSX.Element;
  testID?: string;
};

const SESSION_MENU_HINT_DELAY_MS = 500;

export function SessionMenuItemHint(props: SessionMenuItemHintProps) {
  return () => (
    <Tooltip
      triggerTestID={props.testID}
      delay={SESSION_MENU_HINT_DELAY_MS}
      side="right"
      sideOffset={8}
      class="max-w-64"
      content={<Text>{props.hint}</Text>}
    >
      {props.children}
    </Tooltip>
  );
}
