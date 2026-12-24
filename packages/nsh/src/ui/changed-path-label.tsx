import { Text, View } from "nsh";

import { direction, getInlineStartSide } from "../lib/i18n";
import { TooltipContent } from "./tooltip";

type ChangedPathLabelProps = {
  path: string;
  from?: string;
  nameFirst?: boolean;
  class?: string;
  testID?: string;
};

const ltrText = { writingDirection: "ltr" } as const;
const pathPartStyle = () => ({
  writingDirection: "auto" as const,
  textAlign: getInlineStartSide(direction()),
});

export function ChangedPathLabel(props: ChangedPathLabelProps) {
  const lastSlash = () => props.path.lastIndexOf("/");
  const dir = () => lastSlash() === -1 ? "" : props.path.slice(0, lastSlash());
  const name = () => props.path.slice(lastSlash() + 1);
  const fromDir = () => {
    const from = props.from;
    const slash = from?.lastIndexOf("/") ?? -1;
    return from && slash !== -1 ? from.slice(0, slash) : "";
  };
  const title = () => props.from ? `${props.from} → ${props.path}` : props.path;
  const tooltip = () => (
    <TooltipContent testID={props.testID ? `${props.testID}-title` : undefined}>
      <Text style={ltrText}>{title()}</Text>
    </TooltipContent>
  );

  return lastSlash() === -1 && !props.from ? (
    <Text
      testID={props.testID}
      tooltip={tooltip()}
      class={`min-w-0 shrink truncate text-foreground ${props.class ?? ""}`}
      style={{ direction: "ltr", ...ltrText }}
    >
      {props.path}
    </Text>
  ) : (
    <View
      testID={props.testID}
      tooltip={tooltip()}
      class={`min-w-0 shrink flex-row items-baseline overflow-hidden ${props.nameFirst ? "gap-2" : ""} ${props.class ?? ""}`}
      style={{ direction: "ltr" }}
    >
      {props.from ? (
        <>
          <Text class="min-w-0 shrink truncate text-muted-foreground" style={pathPartStyle()}>{props.from}</Text>
          <Text class="shrink-0 px-1 text-muted-foreground" style={ltrText}>{"→"}</Text>
        </>
      ) : null}
      {props.nameFirst ? (
        <>
          <Text class="max-w-full shrink-0 truncate text-foreground" style={ltrText}>{name()}</Text>
          {dir() && dir() !== fromDir() ? (
            <Text class="min-w-0 shrink truncate text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground" style={ltrText}>{dir()}</Text>
          ) : null}
        </>
      ) : (
        <>
          {dir() ? (
            <Text class="min-w-0 shrink truncate text-muted-foreground" style={pathPartStyle()}>{dir()}</Text>
          ) : null}
          <Text class="max-w-full shrink-0 truncate text-foreground" style={ltrText}>
            {dir() ? <Text class="text-muted-foreground">/</Text> : null}
            {name()}
          </Text>
        </>
      )}
    </View>
  );
}
