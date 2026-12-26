import { computed, effect, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { cx } from "./class-names";
import { DialogFocusScopeContext, initialFocusTarget } from "./dialog/focus-scope";
import type { DialogFocusTarget } from "./dialog/focus-scope";

export type SettingsStackedPanelsProps<T extends string> = {
  active: T;
  panels: ReadonlyArray<readonly [T, () => JSX.Element]>;
  focusOnShow?: boolean;
  className?: string;
  focusTarget?: (key: T) => ViewRef | null | undefined;
  testID?: string;
};

export function SettingsStackedPanels<T extends string>(props: SettingsStackedPanelsProps<T>) {
  const outer = DialogFocusScopeContext();
  return (
    <View testID={props.testID} class={cx("grid min-w-0", props.className)}>
      <Each of={props.panels} key={([key]) => key}>
        {(panel) => {
          const key = panel()[0];
          const shown = () => key === props.active;
          const shouldFocus = computed(() => shown() && props.focusOnShow === true);
          const fields = new Set<DialogFocusTarget>();
          const add = (kind: "preferred" | "field") => (target: DialogFocusTarget) => {
            const own = { ...target, available: () => untracked(shown) && target.available?.() !== false };
            const leaveOuter = outer?.[kind](own);
            fields.add(own);
            return () => {
              fields.delete(own);
              leaveOuter?.();
            };
          };
          const scope = { preferred: add("preferred"), field: add("field") };
          const focusFirst = async () => {
            await Promise.resolve();
            const target = await initialFocusTarget({ named: null, preferred: [], fields: [...fields], box: null });
            if (untracked(shouldFocus)) target?.focus();
          };
          effect(() => {
            if (!shouldFocus()) return;
            untracked(() => {
              const named = props.focusTarget?.(key);
              if (named) named.focus();
              else void focusFirst();
            });
          });
          return (
            <View
              role="group"
              disabled={!shown()}
              accessibilityElementsHidden={!shown()}
              class={cx("col-start-1 row-start-1 min-w-0", !shown() && "invisible pointer-events-none")}
            >
              <DialogFocusScopeContext.Provider value={scope}>{panel()[1]()}</DialogFocusScopeContext.Provider>
            </View>
          );
        }}
      </Each>
    </View>
  );
}
