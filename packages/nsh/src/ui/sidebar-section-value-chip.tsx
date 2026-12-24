import { Text, View } from "nsh";

import { Button } from "./button";
import { Icon } from "./icon";

export function SectionValueChip(props: { label: string; removeLabel: string; testID?: string; onRemove: () => void }) {
  return (
    <View testID={props.testID} class="bg-tile-inset min-w-0 max-w-full flex-row items-center rounded text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
      <Text class="min-w-0 truncate ps-1.5 pe-1">{props.label}</Text>
      <Button
        testID={props.testID ? `${props.testID}-remove` : undefined}
        variant="ghost"
        size="xs"
        class="size-6 shrink-0 rounded p-0 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground pointer-coarse:size-9"
        accessibilityLabel={props.removeLabel}
        onPress={props.onRemove}
      >
        <Icon name="close" class="size-3" />
      </Button>
    </View>
  );
}
