import { Text } from "nsh";

import { Button } from "./button";
import { Icon } from "./icon";
import { settingsAnchor } from "./settings-anchors";

export function SettingsAddButton(props: { settingsItem: string; label: string; onPress: () => void; testID?: string }) {
  const anchor = settingsAnchor(() => props.settingsItem);
  return (
    <Button ref={anchor.ref} testID={props.testID} size="sm" variant="outline" class={anchor.highlightClass()} onPress={() => props.onPress()}>
      <Icon name="add" class="size-4" />
      <Text>{props.label}</Text>
    </Button>
  );
}
