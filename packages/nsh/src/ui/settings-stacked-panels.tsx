import { computed, effect, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { cx } from "./class-names";

export type SettingsStackedPanelsProps<T extends string> = {
  active: T;
  panels: ReadonlyArray<readonly [T, JSX.Element]>;
  focusOnShow?: boolean;
  className?: string;
  focusTarget?: (key: T) => ViewRef | null | undefined;
  testID?: string;
};

export function SettingsStackedPanels<T extends string>(props: SettingsStackedPanelsProps<T>) {
  return (
    <View testID={props.testID} class={cx("grid min-w-0", props.className)}>
      <Each of={props.panels} key={([key]) => key}>
        {(panel) => {
          const key = panel()[0];
          const shown = () => key === props.active;
          const shouldFocus = computed(() => shown() && props.focusOnShow === true);
          effect(() => {
            if (shouldFocus()) untracked(() => props.focusTarget?.(key)?.focus());
          });
          return (
            <View
              role="group"
              disabled={!shown()}
              accessibilityElementsHidden={!shown()}
              class={cx("col-start-1 row-start-1 min-w-0", !shown() && "invisible pointer-events-none")}
            >
              {panel()[1]}
            </View>
          );
        }}
      </Each>
    </View>
  );
}
