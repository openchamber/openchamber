import { Text, View } from "nsh";

import { Button } from "./button";
import { Icon } from "./icon";
import { t } from "../lib/i18n";

const CHIP_TEXT = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

export type SectionValueChipProps = {
  label: string;
  excluded?: boolean;
  onToggle?: () => void;
  removeLabel: string;
  testID?: string;
  onRemove: () => void;
};

export function SectionValueChip(props: SectionValueChipProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const content = () => (
    <>
      {props.excluded ? <Text class="shrink-0 font-semibold">{t("sessions.sidebar.sections.conditionNot")}</Text> : null}
      <Text class="min-w-0 truncate">{props.label}</Text>
    </>
  );
  return (
    <View testID={props.testID} class={`bg-tile-inset min-w-0 max-w-full flex-row items-center rounded ${CHIP_TEXT} text-foreground`}>
      {props.onToggle ? (
        <Button
          testID={part("exclude")}
          variant="ghost"
          size="xs"
          class="min-w-0 shrink gap-1 rounded px-0 ps-1.5 pe-1 hover:bg-accent focus-visible:bg-accent pointer-coarse:min-h-9 pointer-coarse:min-w-9"
          accessibilityLabel={t("sessions.sidebar.sections.excludeCondition", { name: props.label })}
          pressed={props.excluded === true}
          onPress={props.onToggle}
        >
          {content()}
        </Button>
      ) : (
        <View class="min-w-0 shrink flex-row items-center gap-1 ps-1.5 pe-1">{content()}</View>
      )}
      <Button
        testID={part("remove")}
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
