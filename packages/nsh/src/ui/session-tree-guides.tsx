import { View } from "nsh";

import { FILE_TREE_INDENT_PX } from "@/components/views/files/fileTreeRow";
import type { SessionTreeGuide } from "@/components/session/sidebar/sessions/sessionTreeGeometry";

const CORNER_WIDTH_PX = FILE_TREE_INDENT_PX - 7;

export type SessionTreeGuidesProps = {
  guides: readonly SessionTreeGuide[];
  slotStartPx: number;
  testID?: string;
};

export function SessionTreeGuides(props: SessionTreeGuidesProps) {
  return (
    <>
      {props.guides.map(({ level, end }) => {
        const inset = props.slotStartPx + (level - 1) * FILE_TREE_INDENT_PX + 7;
        const testID = props.testID ? `${props.testID}-guide-${level}-${end ? "end" : "line"}` : undefined;
        return end ? (
          <View
            testID={testID}
            accessibilityElementsHidden
            class="pointer-events-none absolute top-0 border-muted-foreground/25"
            style={{
              start: inset,
              width: CORNER_WIDTH_PX,
              height: "50%",
              borderStartWidth: 1,
              borderBottomWidth: 1,
              borderBottomStartRadius: 3,
            }}
          />
        ) : (
          <View
            testID={testID}
            accessibilityElementsHidden
            class="pointer-events-none absolute inset-y-0 bg-muted-foreground/25"
            style={{ start: inset, width: 1 }}
          />
        );
      })}
    </>
  );
}
