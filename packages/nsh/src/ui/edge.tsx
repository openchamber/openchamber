import { platform, View } from "nsh";

const SOFT_SHADOWS = platform.os === "ios";

export type EdgeProps = {
  radius: number;
  outside?: boolean;
  class: string;
};

export function Edge(props: EdgeProps) {
  const offset = props.outside ? -0.5 : 0;
  return (
    <View
      class={`pointer-events-none absolute border-[0.5px] ${props.class}`}
      style={{ top: offset, left: offset, right: offset, bottom: offset, borderRadius: props.radius - offset }}
    />
  );
}

export function HairlineRing(props: { radius: number; class: string }) {
  return (
    <View
      class={`pointer-events-none absolute inset-0 ${SOFT_SHADOWS ? `border-[0.5px] ${props.class.replaceAll("inset-ring-", "border-")}` : `inset-ring-[0.5px] ${props.class}`}`}
      style={{ borderRadius: props.radius }}
    />
  );
}

export function HairlineLight(props: { radius: number; class?: string }) {
  if (SOFT_SHADOWS) return <TopLight radius={props.radius} class={`hidden dark:flex h-[0.5px] bg-foreground/8 ${props.class ?? ""}`} />;
  return (
    <View
      class={`pointer-events-none absolute inset-0 hidden shadow-[inset_0_0.5px_0_0_color-mix(in_srgb,var(--foreground)_8%,transparent)] dark:flex ${props.class ?? ""}`}
      style={{ borderRadius: props.radius }}
    />
  );
}

export function TopLight(props: { radius: number; class: string; testID?: string }) {
  return <View testID={props.testID} class={`pointer-events-none absolute top-0 h-px ${props.class}`} style={{ left: props.radius, right: props.radius }} />;
}
