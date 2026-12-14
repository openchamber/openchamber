import { signal, View } from "nsh";

import ToolPart from "../../src/ui/tool-part";
import { toolPartStates } from "../../src/ui/tool-part.states";
import { probe } from "../probe";

function ToolPartFrame(props: { state: (typeof toolPartStates)[number] }) {
  const state = props.state;
  const open = signal(state.expanded);
  return (
    <View testID={state.id} style={{ width: state.width, direction: state.direction }}>
      <ToolPart
        testID={`${state.id}-row`}
        part={state.part}
        isExpanded={open()}
        isMobile={state.mobile}
        failureReason={state.failureReason}
        onToggle={(partId) => {
          probe(`${state.id}:toggle:${partId}`)();
          open.set(!open());
        }}
        onShowPopup={(content) => probe(`${state.id}:popup:${content.title}`)()}
      />
    </View>
  );
}

export function ToolPartFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {toolPartStates.map((state) => <ToolPartFrame state={state} />)}
    </View>
  );
}
