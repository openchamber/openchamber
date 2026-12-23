import { cleanup, untracked, View } from "nsh";

import { WORK_STATUS_COLUMN_WIDTH } from "../../ported/components/chat/work-status/useWorkStatusVisibility";
import { createWorkStatusHost, registerWorkStatusHost, useRightSlotStore, workStatusHostHeight } from "../../ported/components/layout/rightSlot";
import { memo, select } from "../../state/bind";

export function WorkStatusColumn(props: { testID?: string; rightZoneShown: boolean }) {
  const host = createWorkStatusHost();
  cleanup(registerWorkStatusHost(host));
  const content = memo(() => {
    const render = host.content();
    return render ? untracked(render) : null;
  });
  const reserved = select(useRightSlotStore, (state) => state.workStatusReserved && !state.chatCovered);
  const beside = select(useRightSlotStore, (state) => state.workStatusBesidePanel);
  const covered = select(useRightSlotStore, (state) => state.chatCovered);
  const width = () => reserved() && (!props.rightZoneShown || beside()) ? WORK_STATUS_COLUMN_WIDTH : 0;
  return (
    <View testID={props.testID} class="relative h-full shrink-0 overflow-hidden" style={{ width: width() }}>
      <View class="absolute inset-y-0 start-0 flex-row" style={{ visibility: covered() ? "hidden" : "visible" }}
        onLayout={({ bounds }) => workStatusHostHeight.set(bounds.size.height > 0 ? bounds.size.height : null)}>
        {() => content()}
      </View>
    </View>
  );
}
