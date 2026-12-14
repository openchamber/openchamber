import { Text } from "nsh";
import { Button } from "./button";
import { Tooltip, TooltipContent } from "./tooltip";
import { t } from "../lib/i18n";
import { Icon } from "./icon";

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
        testID={props.testID}
        variant="chip"
        size={compact ? 'sm' : 'default'}
        class="shrink-0"
        accessibilityLabel={label}
        pressed={enabled}
        onPress={() => onChange(!enabled)}
      >
        <Icon name="filter-3" class="size-4" />
        {!compact ? <Text>{label}</Text> : null}
      </Button>
    );
    return (
      compact ? (
        <Tooltip side="bottom" content={<Text>{label}</Text>}>{button}</Tooltip>
      ) : button
    );
  };
}
