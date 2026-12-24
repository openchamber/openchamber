import { computed, View } from "nsh";
import type { ScrollRef, ViewRef } from "nsh";
import { Scrollbar } from "nsh/base";

export type DiffScrollbarColumn = {
  id: string;
  left: number;
  clientWidth: number;
  scrollWidth: number;
  scroll: ScrollRef | null;
};

export type DiffStickyScrollbarProps = {
  containerRef: { readonly current: ViewRef | null };
  columns?: readonly DiffScrollbarColumn[];
  testID?: string;
};

export function DiffStickyScrollbar(props: DiffStickyScrollbarProps) {
  const overflowing = computed(() => {
    const columns = props.columns;
    if (!columns || !props.containerRef.current) return [];
    return columns.filter((column) => column.scroll && column.scrollWidth - column.clientWidth > 1);
  });

  return () => overflowing().length > 0 && (
    <View
      testID={props.testID}
      accessibilityElementsHidden
      focusable={false}
      class="w-full shrink-0 h-2.5 bg-background"
      style={{ position: "sticky", bottom: 0, zIndex: 10 }}
    >
      <Each of={overflowing()} key={(column) => column.id}>
        {(column) => (
          <View
            testID={props.testID && `${props.testID}-${column().id}`}
            class="absolute inset-y-0"
            style={{ left: column().left, width: column().clientWidth, direction: "ltr" }}
          >
            <Scrollbar
              scroll={column().scroll ?? undefined}
              axis="horizontal"
              mode="always"
              minThumbLength={20}
              thumbTestID={props.testID && `${props.testID}-thumb`}
              focusable={false}
              class="h-full w-full justify-end"
              thumbClass="h-1.5 rounded-full bg-oc-scrollbar-thumb hover:bg-oc-scrollbar-thumb-hover active:bg-oc-scrollbar-thumb-hover"
            />
          </View>
        )}
      </Each>
    </View>
  );
}
