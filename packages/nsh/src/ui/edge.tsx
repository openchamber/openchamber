import { View } from "nsh";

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

export function TopLight(props: { radius: number; class: string; testID?: string }) {
  return <View testID={props.testID} class={`pointer-events-none absolute top-0 h-px ${props.class}`} style={{ left: props.radius, right: props.radius }} />;
}
