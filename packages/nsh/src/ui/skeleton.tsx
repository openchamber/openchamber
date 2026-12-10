import { View } from "nsh";

export function Skeleton(props: { class?: string; testID?: string }) {
  return <View testID={props.testID} class={`rounded-xl bg-accent ${props.class ?? ""}`} />;
}
