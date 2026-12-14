import { cleanup, View } from "nsh";
import type { JSX } from "nsh";

import { registerWorkStatusPopup } from "./work-status-toggles";

/** Marks a popup the Work status card opened, as React's data-work-status-popup:
 * a press inside it does not close the floating card. `active` is whether the
 * popup is open (true when left out). */
export function WorkStatusPopupRegion(props: { active?: boolean; class?: string; children?: JSX.Element }) {
  const region = registerWorkStatusPopup(() => props.active ?? true);
  cleanup(region.remove);
  return (
    <View ref={region.ref} onLayout={region.update} class={props.class}>
      {props.children}
    </View>
  );
}
