import { Text, View } from "nsh";

import { FILE_TREE_INDENT_PX } from "@/components/views/files/fileTreeRow";

import { SessionTreeGuides } from "../../src/ui/session-tree-guides";
import {
  sessionTreeGuideStates,
  sessionTreeGuidesOf,
  type SessionTreeGuideState,
} from "../../src/ui/session-tree-guides.states";
import { probe } from "../probe";

function GuideRow(props: { state: SessionTreeGuideState }) {
  const guides = sessionTreeGuidesOf(props.state);
  const lastGuide = guides[guides.length - 1];
  const rowLevel = lastGuide?.level ?? 0;
  const slotInset = props.state.slotStartPx + Math.max(0, rowLevel - 1) * FILE_TREE_INDENT_PX;
  const activateDisclosure = probe(`disclosure:${props.state.id}`);

  return (
    <>
      <View
        testID={`${props.state.id}-row`}
        focusable={false}
        class="relative h-full w-full cursor-pointer flex-row items-center rounded-[7px] bg-surface-elevated text-foreground text-[13.5px] leading-[20px] hover:bg-interactive-hover/60"
        style={{ paddingStart: slotInset + 20 }}
        onPress={probe(`row:${props.state.id}`)}
      >
        <Text testID={`${props.state.id}-title`}>{props.state.title}</Text>
      </View>
      {guides.length > 0 ? (
        <View
          testID={`${props.state.id}-disclosure`}
          role="button"
          focusable
          accessibilityLabel={`Toggle ${props.state.title}`}
          class="absolute rounded-[4px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{ start: slotInset, top: (props.state.height - 16) / 2, width: 14, height: 16 }}
          onPress={activateDisclosure}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") activateDisclosure();
          }}
        />
      ) : null}
    </>
  );
}

export function SessionTreeGuidesFixture() {
  return (
    <View
      testID="fixture"
      class="self-start flex-col bg-background text-foreground antialiased"
      style={{ gap: 8, padding: 16 }}
    >
      {sessionTreeGuideStates.map((state) => (
        <View
          testID={state.id}
          class="relative flow-root"
          style={{ width: state.width, height: state.height, direction: state.direction }}
        >
          <GuideRow state={state} />
          <SessionTreeGuides guides={sessionTreeGuidesOf(state)} slotStartPx={state.slotStartPx} testID={state.id} />
        </View>
      ))}
    </View>
  );
}
