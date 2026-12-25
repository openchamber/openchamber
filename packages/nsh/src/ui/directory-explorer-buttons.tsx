import { Text } from "nsh";
import type { JSX } from "nsh";

import { Button } from "./button";
import { KeepFieldFocus } from "./keep-field-focus";
import { Tooltip } from "./tooltip";

export function PathFieldButton(props: {
  testID?: string;
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  muted: boolean;
  onPress: () => void;
  children: JSX.Element;
}) {
  return (
    <KeepFieldFocus class="shrink-0">
      <Tooltip side="top" content={<Text>{props.label}</Text>}>
        <Button
          testID={props.testID}
          variant="ghost"
          size="sm"
          pressed={props.pressed}
          disabled={props.disabled}
          onPress={props.onPress}
          accessibilityLabel={props.label}
          class={`size-7 shrink-0 px-0 ${props.muted ? "text-muted-foreground" : ""}`}
        >
          {props.children}
        </Button>
      </Tooltip>
    </KeepFieldFocus>
  );
}

export function AddFolderButton(props: { testID?: string; label: string; mobile: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <KeepFieldFocus class={props.mobile ? "min-w-0 flex-1" : "min-w-0 max-w-72 shrink"}>
      <Button testID={props.testID} size="sm" disabled={props.disabled} onPress={props.onPress} accessibilityLabel={props.label} class="min-w-0">
        <Text class="min-w-0 shrink truncate">{props.label}</Text>
      </Button>
    </KeepFieldFocus>
  );
}
