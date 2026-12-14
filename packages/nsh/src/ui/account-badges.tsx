import { Text } from "nsh";

export type OpenChamberBadgeProps = {
  testID?: string;
};

const PRODUCT_NAME = 'OpenChamber';

export function OpenChamberBadge(props: OpenChamberBadgeProps) {
  return () => {
    return (
      <Text
        testID={props.testID}
        class="shrink-0 rounded-md bg-interactive-hover px-1.5 text-[12px] leading-[17px] text-muted-foreground"
      >
        {PRODUCT_NAME}
      </Text>
    );
  };
}
