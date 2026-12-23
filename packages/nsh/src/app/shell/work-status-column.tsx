import { cleanup, untracked, View } from "nsh";

import { createWorkStatusHost, registerWorkStatusHost, useRightSlotStore } from "../../ported/components/layout/rightSlot";
import { memo, select } from "../../state/bind";

export function WorkStatusColumn(props: { testID?: string }) {
  const host = createWorkStatusHost();
  cleanup(registerWorkStatusHost(host));
  const content = memo(() => {
    const render = host.content();
    return render ? untracked(render) : null;
  });
  const covered = select(useRightSlotStore, (state) => state.chatCovered);
  return (
    <View testID={props.testID} class={`h-full shrink-0 flex-row ${covered() ? "hidden" : ""}`}>
      {() => content()}
    </View>
  );
}
