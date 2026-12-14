import { Text, View } from "nsh";

import { SessionLeadSlot, SessionLeadToggle, SessionTreeChevron } from "../../src/ui/session-row-chevrons";
import { sessionRowChevronsStates } from "../../src/ui/session-row-chevrons.states";
import type { SessionRowChevronsState } from "../../src/ui/session-row-chevrons.states";
import { probe } from "../probe";

function Part(props: { state: SessionRowChevronsState }) {
  const { id, kind, expanded, avatar, withChevron, alwaysShowActions } = props.state;
  if (kind === "tree") return <SessionTreeChevron testID={`${id}-control`} expanded={expanded} onToggle={probe(`${id}:onToggle`)} />;
  if (kind === "toggle") {
    return (
      <View class="relative h-3.5 w-3.5 shrink-0">
        <SessionLeadToggle testID={`${id}-control`} expanded={expanded} onToggle={probe(`${id}:onToggle`)} />
      </View>
    );
  }
  return (
    <SessionLeadSlot
      testID={`${id}-control`}
      sessionId={`${id}-session`}
      avatar={avatar}
      alwaysShowActions={alwaysShowActions}
      chevron={withChevron ? <SessionLeadToggle testID={`${id}-toggle`} expanded={expanded} onToggle={probe(`${id}:onToggle`)} /> : null}
    />
  );
}

export function SessionRowChevronsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sessionRowChevronsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <View testID={state.id} class="group h-7 flex-row items-center gap-1.5 px-2 text-[13.5px] leading-[20px]">
            <Part state={state} />
            <Text class="min-w-0 flex-1 truncate">{state.label}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}
