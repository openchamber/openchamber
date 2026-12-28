import { Text, View } from "nsh";
import { TODO_STATUS_ICON } from "@/components/chat/todoStatus";
import type { TodoItem } from "@/lib/opencode/tools";

import { Icon } from "./icon";
import { ToolScrollableSection } from "./tool-scrollable-section";
import { TOOL_SURFACE_META_TEXT } from "./tool-row-text";

export function ToolTodoList(props: {
  items: readonly TodoItem[];
  testID?: string;
  itemTestID?: (index: number) => string | undefined;
}) {
  return (
    <ToolScrollableSection testID={props.testID} maxHeightClass="max-h-[40vh]" disableHorizontal>
      <View role="list" class="min-w-0 gap-1">
        {props.items.map((item, index) => {
          const settled = item.status === "completed" || item.status === "cancelled";
          const color = item.status === "completed" ? "text-status-success"
            : item.status === "in_progress" ? "text-status-info" : "text-muted-foreground";
          return (
            <View testID={props.itemTestID?.(index)} class="min-w-0 flex-row items-start gap-2">
              <View class="h-[1.125rem] shrink-0 flex-row items-center">
                <Icon name={TODO_STATUS_ICON[item.status].name} class={`size-3.5 ${color}`} />
              </View>
              <Text class={`min-w-0 flex-1 ${TOOL_SURFACE_META_TEXT} ${settled ? "text-muted-foreground line-through" : "text-foreground"}`}>
                {item.content}
              </Text>
            </View>
          );
        })}
      </View>
    </ToolScrollableSection>
  );
}
