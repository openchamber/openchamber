import { Text, View } from "nsh";

import { MobileRowChevron, MobileShowControl, MobileSwipeAction, MobileTwoLineLayout } from "../../src/ui/mobile-row-parts";
import { MOBILE_ROW_HEIGHT, mobileRowPartsStates } from "../../src/ui/mobile-row-parts.states";
import type { MobileRowPartsState } from "../../src/ui/mobile-row-parts.states";
import { probe } from "../probe";

function Part(props: { state: MobileRowPartsState }) {
  const state = props.state;
  switch (state.kind) {
    case "chevron":
      return <MobileRowChevron testID={state.id} expanded={state.expanded} kind={state.chevronKind} label={state.label} onToggle={probe(`${state.id}:toggle`)} />;
    case "two-line":
      return (
        <MobileTwoLineLayout
          testID={state.id}
          indent={state.indent}
          onSelect={state.selectable ? probe(`${state.id}:select`) : undefined}
          ariaLabel={state.title}
          chevron={state.chevron ? <MobileRowChevron expanded={false} kind="session" label={state.title} onToggle={probe(`${state.id}:toggle`)} /> : null}
          firstLine={<Text class="min-w-0 flex-1 truncate text-[14px] leading-5 text-foreground">{state.title}</Text>}
          secondLine={state.detail ? <Text class="min-w-0 truncate text-[12px] leading-4">{state.detail}</Text> : null}
          secondLineEnd={state.end ? <Text class="text-[12px] leading-4 text-muted-foreground">{state.end}</Text> : undefined}
        />
      );
    case "swipe":
      return (
        <View class="flex-row" style={{ height: MOBILE_ROW_HEIGHT }}>
          <MobileSwipeAction
            testID={state.id}
            icon={state.icon}
            label={state.label}
            revealed
            tone={state.tone}
            armed={state.armed}
            disabled={state.disabled}
            onClick={probe(`${state.id}:click`)}
          />
        </View>
      );
    case "show":
      return <MobileShowControl testID={state.id} more={state.more} fewer={state.fewer} hiddenNodes={[]} indent={state.indent} onShow={(kind) => probe(`${state.id}:${kind}`)()} />;
  }
}

export function MobileRowChevronFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {mobileRowPartsStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-row" style={{ width: state.width, direction: state.direction }}>
          <Part state={state} />
        </View>
      ))}
    </View>
  );
}
