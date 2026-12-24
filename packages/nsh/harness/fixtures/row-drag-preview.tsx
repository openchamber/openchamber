import { host, platform, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { RowDragPreview } from "../../src/ui/row-drag-preview";
import { rowDragPreviewHeight, rowDragPreviewStates, rowDragPreviewUntitledKey } from "../../src/ui/row-drag-preview.states";
import { probe } from "../probe";

export function RowDragPreviewFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {rowDragPreviewStates.map(({ id, width, direction, copy }) => (
        <View testID={`${id}-frame`} class="bg-oc-shell" style={{ width, height: rowDragPreviewHeight, direction }}>
          <RowDragPreview
            testID={id}
            copy={copy === null ? <View testID={`${id}-copy`} /> : (
              <View
                testID={`${id}-copy`}
                class={`h-7 flex-row items-center gap-2 px-2 ${copy.selected ? "bg-interactive-selection" : ""}`}
              >
                <View testID={`${id}-mark`} class="size-2 shrink-0 rounded-full bg-muted-foreground" />
                <Text testID={`${id}-label`} class="min-w-0 truncate text-start text-[13.5px] leading-5">
                  {copy.title ?? t(rowDragPreviewUntitledKey)}
                </Text>
              </View>
            )}
          />
        </View>
      ))}
    </View>
  );
}
