import { platform, Text, View, type JSX } from "nsh";

export const touch = platform.idiom === "phone" || platform.idiom === "pad";
export const isText = (node: JSX.Element): node is JSX.Element & (string | number) => Object(node) instanceof String || Object(node) instanceof Number;

export const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export const SETTINGS_OPTION_STACK_CLASS = "flex flex-col gap-1.5";
export const SETTINGS_HELPER_CLASS = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";
export const RADIO_LABEL_CLASS = "text-[13.5px] leading-[1.2] max-[1025px]:pointer-coarse:text-[14px] font-normal text-foreground";
export function Content(props: { node: JSX.Element; class?: string; testID?: string }) {
  return () =>
    isText(props.node) ? (
      <Text testID={props.testID} class={props.class}>
        {String(props.node)}
      </Text>
    ) : (
      <View testID={props.testID} class={props.class}>
        {props.node}
      </View>
    );
}
