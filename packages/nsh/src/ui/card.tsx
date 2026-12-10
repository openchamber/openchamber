import { Text, View } from "nsh";
import type { JSX } from "nsh";

type PartProps = {
  children?: JSX.Element;
  class?: string;
  testID?: string;
};

export function Card(props: PartProps) {
  return (
    <View
      testID={props.testID}
      class={`flex-col gap-6 rounded-[12px] border border-border bg-card py-6 text-card-foreground ${props.class ?? ""}`}
    >
      {props.children}
    </View>
  );
}

export function CardHeader(props: PartProps) {
  return (
    <View testID={props.testID} class={`flex-col items-start gap-1.5 px-6 ${props.class ?? ""}`}>
      {props.children}
      <View />
    </View>
  );
}

export function CardTitle(props: PartProps & { label?: string }) {
  return (
    <View testID={props.testID} class={`self-stretch text-[16px] leading-[16px] font-semibold ${props.class ?? ""}`}>
      {props.label === undefined ? props.children : <Text>{props.label}</Text>}
    </View>
  );
}

export function CardContent(props: PartProps) {
  return (
    <View testID={props.testID} class={`px-6 ${props.class ?? ""}`}>
      {props.children}
    </View>
  );
}
