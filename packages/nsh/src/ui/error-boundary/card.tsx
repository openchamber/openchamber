import { View } from "nsh";
import type { JSX } from "nsh";

type SectionProps = { children?: JSX.Element; testID?: string; class?: string };

export function Card(props: SectionProps) {
  return (
    <View
      testID={props.testID}
      class={`gap-6 rounded-xl border border-border bg-card py-6 text-surface-elevated-foreground ${props.class ?? ""}`}
    >
      {props.children}
    </View>
  );
}

export function CardHeader(props: SectionProps) {
  return (
    <View testID={props.testID} class={`items-stretch gap-1.5 px-6 pb-1.5 ${props.class ?? ""}`}>
      {props.children}
    </View>
  );
}

export function CardTitle(props: SectionProps) {
  return (
    <View testID={props.testID} class={`font-semibold text-[16px] leading-[16px] ${props.class ?? ""}`}>
      {props.children}
    </View>
  );
}

export function CardContent(props: SectionProps) {
  return (
    <View testID={props.testID} class={`px-6 ${props.class ?? ""}`}>
      {props.children}
    </View>
  );
}
