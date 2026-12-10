import { Text } from "nsh";
import type { JSX } from "nsh";
import { useHook } from "../state/hooks/use-hook";
import React from 'react';
import { Tooltip, TooltipContent } from "./tooltip";

export type SessionMenuItemHintProps = {
  hint: string;
  children: JSX.Element;
  testID?: string;
};

const SESSION_MENU_HINT_DELAY_MS = 500;

export function SessionMenuItemHint(props: SessionMenuItemHintProps) {
  const view = useHook(() => {
    const { hint, children } = props;
    const [open, setOpen] = React.useState(false);
    return () => (
      <Tooltip
        delay={SESSION_MENU_HINT_DELAY_MS}
        open={open}
        onOpenChange={(next, details) => {
                if (next && details.reason === 'trigger-focus') return;
                setOpen(next);
              }}
        side="right"
        sideOffset={8}
        class="max-w-64"
        content={<Text>{hint}</Text>}
      >
        {children}
      </Tooltip>
    );
  });
  return () => view()();
}
