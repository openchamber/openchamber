import { Text as NshText, View } from "nsh";
import type { JSX, TextStyle } from "nsh";

import { cx } from "./class-names";
import { FileTypeIcon } from "./file-type-icon";
import { Text } from "./text";
import { TooltipContent } from "./tooltip";
import { direction, getInlineStartSide } from "../lib/i18n";

export const TOOL_ROW_DESCRIPTION_CLASS = "text-[12.5px] leading-[24px] tracking-normal";

const UI_LABEL = "text-[13.5px] leading-[20px]";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const startTruncated = (): TextStyle => ({
  writingDirection: "auto",
  textOverflow: "ellipsis-start",
  textAlign: getInlineStartSide(direction()),
});

const ltrText: TextStyle = { writingDirection: "ltr" };

const pathTooltip = (path: string, testID: string | undefined) => (
  <TooltipContent testID={part(testID, "title")}>
    <NshText style={ltrText}>{path}</NshText>
  </TooltipContent>
);

const splitPath = (path: string) => {
  const lastSlash = path.lastIndexOf("/");
  const dir = path.slice(0, lastSlash);
  const hasAbsoluteRoot = dir.startsWith("/");
  return { name: path.slice(lastSlash + 1), hasAbsoluteRoot, displayDir: hasAbsoluteRoot ? dir.slice(1) : dir };
};

export const renderPathLikeGitChanges = (path: string, grow = true, testID?: string): JSX.Element => {
  if (path.lastIndexOf("/") === -1) {
    return (
      <NshText
        testID={testID}
        tooltip={pathTooltip(path, testID)}
        class={cx("min-w-0 truncate text-foreground", UI_LABEL, grow && "flex-1")}
        style={startTruncated()}
      >
        {path}
      </NshText>
    );
  }
  const { name, hasAbsoluteRoot, displayDir } = splitPath(path);
  return (
    <View
      testID={testID}
      tooltip={pathTooltip(path, testID)}
      class={cx("min-w-0 flex-row items-baseline overflow-hidden", UI_LABEL, grow && "flex-1")}
      style={{ direction: "ltr" }}
    >
      {hasAbsoluteRoot ? (
        <NshText testID={part(testID, "root")} class="shrink-0 text-muted-foreground">
          /
        </NshText>
      ) : null}
      <NshText testID={part(testID, "dir")} class="min-w-0 shrink truncate text-muted-foreground" style={startTruncated()}>
        {displayDir}
      </NshText>
      <NshText testID={part(testID, "name")} class="shrink-0" style={ltrText}>
        <NshText class="text-muted-foreground">/</NshText>
        <NshText class="text-foreground">{name}</NshText>
      </NshText>
    </View>
  );
};

export const renderAnimatedPathWithIcon = (
  path: string,
  animate = true,
  grow = true,
  showFileIcons = true,
  textClassName = TOOL_ROW_DESCRIPTION_CLASS,
  testID?: string,
): JSX.Element => {
  const variant = animate ? "generate-effect" : "static";
  const icon = showFileIcons ? <FileTypeIcon testID={part(testID, "icon")} filePath={path} class="h-3.5 w-3.5 shrink-0" /> : null;
  if (path.lastIndexOf("/") === -1) {
    return (
      <View
        testID={testID}
        tooltip={pathTooltip(path, testID)}
        class={cx("min-w-0 shrink flex-row items-center gap-1 overflow-hidden", grow && "flex-1")}
      >
        {icon}
        <Text
          testID={part(testID, "name")}
          variant={variant}
          class={cx("min-w-0 shrink truncate whitespace-nowrap text-tools-title", textClassName, grow && "flex-1")}
        >
          {path}
        </Text>
      </View>
    );
  }
  const { name, hasAbsoluteRoot, displayDir } = splitPath(path);
  return (
    <View
      testID={testID}
      tooltip={pathTooltip(path, testID)}
      class={cx("min-w-0 shrink flex-row items-center gap-1 overflow-hidden", grow && "flex-1")}
    >
      {icon}
      <View
        testID={part(testID, "path")}
        class={cx("min-w-0 max-w-full shrink flex-row items-baseline overflow-hidden", textClassName, grow && "flex-1")}
        style={{ direction: "ltr" }}
      >
        {hasAbsoluteRoot ? (
          <NshText testID={part(testID, "root")} class="shrink-0 text-tools-description">
            /
          </NshText>
        ) : null}
        <NshText
          testID={part(testID, "dir")}
          class="min-w-0 shrink truncate whitespace-nowrap text-tools-description"
          style={startTruncated()}
        >
          {displayDir}
        </NshText>
        <NshText testID={part(testID, "slash")} class="shrink-0 text-tools-description">
          /
        </NshText>
        <Text testID={part(testID, "name")} variant={variant} class="shrink-0 text-tools-title">
          {name}
        </Text>
      </View>
    </View>
  );
};
