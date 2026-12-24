import { Text } from "nsh";
import type { JSX } from "nsh";
import { Tooltip, useTooltipTrigger } from "./tooltip";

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
      hold={false}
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

// The same hint carried by the item's own view. A submenu trigger takes it this way: `Submenu`
// makes the root of its trigger the menu item, so a `SessionMenuItemHint` around the trigger
// would be a second menu item of the same name beside the trigger's own.
export function useSessionMenuItemHint(hint: () => string) {
  return useTooltipTrigger({
    delay: SESSION_MENU_HINT_DELAY_MS,
    side: "right",
    sideOffset: 8,
    class: "max-w-64",
    content: <Text>{hint()}</Text>,
  });
}
