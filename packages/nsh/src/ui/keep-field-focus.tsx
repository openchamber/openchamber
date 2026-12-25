import { context, View } from "nsh";
import type { JSX } from "nsh";

export const KeepsFieldFocus = context(false);

export function KeepFieldFocus(props: { off?: boolean; class?: string; children?: JSX.Element }) {
  return (
    <KeepsFieldFocus.Provider value={true}>
      <View focusable={props.off ? undefined : false} class={props.class}>{props.children}</View>
    </KeepsFieldFocus.Provider>
  );
}
