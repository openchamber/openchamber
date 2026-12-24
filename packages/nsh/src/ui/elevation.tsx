import { View } from "nsh";

import { Edge, TopLight } from "./edge";

export const RAISED_SHADOW =
  "shadow-[0_1px_2px_-0.5px_rgba(0,0,0,0.06),0_4px_10px_-2px_rgba(0,0,0,0.07)] dark:shadow-[0_2px_4px_0_rgba(0,0,0,0.25),0_1px_2px_0_rgba(0,0,0,0.25)]";

export const RAISED_ELEVATION =
  "shadow-[inset_0_1px_0_0_rgba(255,255,255,0.7),0_0_0_0.5px_rgba(0,0,0,0.14),0_1px_2px_-0.5px_rgba(0,0,0,0.06),0_4px_10px_-2px_rgba(0,0,0,0.07)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04),inset_0_0_0_0.5px_rgba(255,255,255,0.08),0_0_0_0.5px_rgba(0,0,0,0.55),0_2px_4px_0_rgba(0,0,0,0.25),0_1px_2px_0_rgba(0,0,0,0.25)]";

export const FLOATING_CAST_SHADOW =
  "shadow-[0_1px_2px_-0.5px_rgba(0,0,0,0.08),0_4px_10px_-2px_rgba(0,0,0,0.11),0_14px_28px_-6px_rgba(0,0,0,0.12)] dark:shadow-[0_8px_16px_0_rgba(0,0,0,0.25),0_4px_8px_0_rgba(0,0,0,0.25)]";

export const FLOATING_SHADOW =
  "shadow-[inset_0_1px_0_0_rgba(255,255,255,0.7),0_0_0_0.5px_rgba(0,0,0,0.14),0_1px_2px_-0.5px_rgba(0,0,0,0.08),0_4px_10px_-2px_rgba(0,0,0,0.11),0_14px_28px_-6px_rgba(0,0,0,0.12)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04),inset_0_0_0_0.5px_rgba(255,255,255,0.08),0_0_0_0.5px_rgba(0,0,0,0.55),0_8px_16px_0_rgba(0,0,0,0.25),0_4px_8px_0_rgba(0,0,0,0.25)]";

export function SurfaceEdges(props: { radius: number }) {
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

export const FloatingEdges = SurfaceEdges;

export function WorkspacePanelEdge() {
  return (
    <>
      <View class="pointer-events-none absolute inset-0 z-50 rounded-[12px] ring-[0.5px] ring-inset ring-oc-elevation-ring" />
      <View class="pointer-events-none absolute inset-0 z-50 hidden dark:flex">
        <TopLight radius={12} class="h-[0.5px] bg-white/6" />
      </View>
    </>
  );
}
