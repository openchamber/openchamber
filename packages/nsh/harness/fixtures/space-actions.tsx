import { View } from "nsh";

import { SpaceActionsMenu, SpaceMenuItems, type SpaceMenuActions, type SpaceMenuSlots } from "../../src/ui/space-actions";
import { SPACE_ITEM_CLASS, SPACE_TRIGGER_CLASS, spaceActionsStates, spaceMenuOf, type SpaceActionsState } from "../../src/ui/space-actions.states";
import { cx } from "../../src/ui/class-names";
import { probe } from "../probe";

const slots: SpaceMenuSlots = {
  Item: (props) => (
    <View testID={props.testID} role="button" disabled={props.disabled} class={cx(SPACE_ITEM_CLASS, props.className, props.disabled && "opacity-50")} onPress={props.onClick}>
      {props.children}
    </View>
  ),
  Separator: () => <View class="my-1 h-px bg-border" />,
};

const menuOf = (state: SpaceActionsState): SpaceMenuActions => ({
  ...spaceMenuOf(state.entry),
  busy: state.busy === true,
  unavailable: () => false,
});

export function SpaceActionsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {spaceActionsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          {state.kind === "items" ? (
            <View testID={state.id} class="flex-col">
              <SpaceMenuItems
                testID={state.id}
                spaceId={state.id}
                slots={slots}
                omit={state.omit}
                menu={menuOf(state)}
                onApply={(id) => probe(`apply:${id}`)()}
                onAccess={(id) => probe(`access:${id}`)()}
                onPick={(id, action) => probe(`pick:${id}:${action}`)()}
              />
            </View>
          ) : (
            <SpaceActionsMenu
              testID={state.id}
              spaceId={state.id}
              label={state.name}
              className={SPACE_TRIGGER_CLASS}
              menu={menuOf(state)}
              onPick={(id, action) => probe(`pick:${id}:${action}`)()}
            />
          )}
        </View>
      ))}
    </View>
  );
}
