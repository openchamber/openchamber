import { computed, Text, View } from "nsh";

export type StreamingPlainTextOutputProps = {
  output: string;
  testID?: string;
};

export function StreamingPlainTextOutput(props: StreamingPlainTextOutputProps) {
  const hasOutput = computed(() => props.output !== "");
  return (
    <View testID={props.testID} selectable class="w-full">
      {hasOutput() ? (
        <Text class="m-0 whitespace-pre-wrap break-words font-mono text-[12px] leading-[22px] font-normal text-start select-text antialiased">
          {props.output}
        </Text>
      ) : null}
    </View>
  );
}
