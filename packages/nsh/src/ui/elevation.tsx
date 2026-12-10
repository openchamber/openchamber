import { View } from "nsh";

import { Edge, TopLight } from "./edge";

export const FLOATING_SHADOW =
  "shadow-[0_1px_2px_-0.5px_rgba(0,0,0,0.08),0_4px_10px_-2px_rgba(0,0,0,0.11),0_14px_28px_-6px_rgba(0,0,0,0.12)] dark:shadow-[0_8px_16px_0_rgba(0,0,0,0.25),0_4px_8px_0_rgba(0,0,0,0.25)]";

export function FloatingEdges(props: { radius: number }) {
  return (
    <>
      <TopLight radius={props.radius} class="bg-white/70 dark:bg-white/4" />
      <Edge radius={props.radius} outside class="border-oc-elevation-ring dark:border-black/55" />
      <View class="hidden dark:flex absolute inset-0 pointer-events-none">
        <Edge radius={props.radius} class="border-oc-elevation-ring" />
      </View>
    </>
  );
}
