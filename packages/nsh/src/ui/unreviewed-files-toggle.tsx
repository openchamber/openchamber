import { Image, Text } from "nsh";
import { Button } from "./button";
import { Tooltip, TooltipContent } from "./tooltip";
import { t } from "../lib/i18n";
import { icons } from "./icons";

export type UnreviewedFilesToggleProps = {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
  compact?: boolean;
  testID?: string;
};

export function UnreviewedFilesToggle(props: UnreviewedFilesToggleProps) {
  return () => {
    const { enabled, onChange, compact } = props;
    const label = t('diffView.reviewed.unreviewedOnly');
    const button = (
      <Button
        variant="chip"
        size={compact ? 'sm' : 'default'}
        class="shrink-0"
        accessibilityLabel={label}
        pressed={enabled}
        onPress={() => onChange(!enabled)}
      >
        <Image src={icons["filter-3"]} accessibilityElementsHidden class="tint-current size-4" />
        {!compact ? <Text>{label}</Text> : null}
      </Button>
    );
    return (
      compact ? (
        <Tooltip triggerTestID={props.testID} side="bottom" content={<Text>{label}</Text>}>{button}</Tooltip>
      ) : button
    );
  };
}
