import { Text } from "nsh";

import { touchType } from "../host/touch-type";

export type OpenChamberBadgeProps = {
  parentText?: "12px" | "13px";
  testID?: string;
};

const PRODUCT_NAME = 'OpenChamber';

export function OpenChamberBadge(props: OpenChamberBadgeProps) {
  return () => {
    return (
      <Text
        testID={props.testID}
        class={`shrink-0 rounded-md bg-interactive-hover px-1.5 text-muted-foreground ${touchType() && props.parentText === "13px" ? "text-[13px] leading-[19px]" : "text-[12px] leading-[17px]"}`}
      >
        {PRODUCT_NAME}
      </Text>
    );
  };
}
