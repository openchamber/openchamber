import { Image, signal, Text as NativeText, View } from "nsh";
import type { JSX } from "nsh";

import type { TurnActivityRecord as TurnActivityPart } from "@/components/chat/lib/turns/types";
import { isSkillFilePath } from "@/components/chat/work-status/loadedSkills";
import { useGuestToolPresentation } from "@/lib/guests/tool-presentation";
import { isSkillTool } from "@/lib/opencode/tools";
import { getRelativeFilePath } from "@/lib/path-utils";
import { getToolMetadata, isImageFile } from "@/lib/toolHelpers";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { ChatExternalLink } from "./chat-external-link";
import { cx } from "./class-names";
import { FileTypeIcon } from "./file-type-icon";
import { Icon } from "./icon";
import { MinDurationShineText } from "./min-duration-shine-text";
import { rowTooltip } from "./row-tooltip";
import { Text } from "./text";
import { getToolIcon } from "./tool-presentation";
import { Tooltip } from "./tooltip";

const TOOL_ROW_TEXT_CLASS = "text-[12.5px] leading-5 sm:leading-6 tracking-normal";
const TOOL_ROW_TITLE_CLASS = cx("font-normal", TOOL_ROW_TEXT_CLASS);
const TOOL_ROW_DESCRIPTION_CLASS = TOOL_ROW_TEXT_CLASS;

export type StaticToolDetails = {
  getToolFilePath: (activity: TurnActivityPart) => string | null | undefined;
  getToolReadOffset: (activity: TurnActivityPart) => number | undefined;
  getToolShortDescription: (activity: TurnActivityPart) => string | null | undefined;
  getToolSkillMetadata: (activity: TurnActivityPart) => { name?: string | null; directory?: string | null };
  isActivityRunning: (activity: TurnActivityPart) => boolean;
  resolveSkillFilePath: (path: string) => string;
  openFile: (filePath: string, offset?: number) => void;
  openImage: (filePath: string) => void;
};

export type StaticToolRowProps = {
  toolName: string;
  activities: TurnActivityPart[];
  animateTailText: boolean;
  toolDetails?: StaticToolDetails;
  canOpenImageExpanded?: boolean;
  currentDirectory?: string;
  skills?: readonly { name: string; path: string }[];
  onOpenSkillSettings?: (name: string, directory: string) => void;
  faviconUrl?: (href: string) => string | null;
  testID?: string;
};

function ExternalLinkFavicon(props: { href: string; faviconUrl?: (href: string) => string | null }) {
  const failed = signal(false);
  return () => {
    const url = props.faviconUrl?.(props.href) ?? null;
    if (!url || failed()) return null;
    return (
      <View class="size-[18px] shrink-0 items-center justify-center rounded bg-surface-subtle">
        <Image src={url} accessibilityElementsHidden class="size-3.5 rounded-sm" onError={() => failed.set(true)} />
      </View>
    );
  };
}

const readFilePath = (displayPath: string, animate: boolean): JSX.Element => {
  const lastSlash = displayPath.lastIndexOf("/");
  if (lastSlash === -1) {
    return (
      <View class="min-w-0 flex-1" tooltip={rowTooltip(displayPath)}>
        <Text
          variant={animate ? "generate-effect" : "static"}
          class={cx("min-w-0 truncate whitespace-nowrap text-tools-title", TOOL_ROW_DESCRIPTION_CLASS)}
        >
          {displayPath}
        </Text>
      </View>
    );
  }
  const dir = displayPath.slice(0, lastSlash);
  const name = displayPath.slice(lastSlash + 1);
  const absolute = dir.startsWith("/");
  const displayDir = absolute ? dir.slice(1) : dir;
  return (
    <View
      class={cx("min-w-0 max-w-full flex-1 flex-row items-baseline overflow-hidden", TOOL_ROW_DESCRIPTION_CLASS)}
      style={{ direction: "ltr" }}
      tooltip={rowTooltip(displayPath)}
    >
      {absolute ? <NativeText class="shrink-0 text-tools-description">/</NativeText> : null}
      <NativeText class="min-w-0 shrink truncate whitespace-nowrap text-tools-description" style={{ writingDirection: "rtl" }}>{displayDir}</NativeText>
      <NativeText class="shrink-0 text-tools-description">/</NativeText>
      <Text variant={animate ? "generate-effect" : "static"} class="shrink-0 text-tools-title">{name}</Text>
    </View>
  );
};

export function StaticToolRow(props: StaticToolRowProps) {
  const showToolFileIcons = select(useUIStore, (state) => state.showToolFileIcons);
  const firstToolName = () => {
    const first = props.activities[0]?.part;
    return first?.type === "tool" ? first.tool : null;
  };
  const presentation = useHook(() => useGuestToolPresentation(firstToolName()));
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const details = () => props.toolDetails;
  const directory = () => props.currentDirectory ?? "";

  const displayName = () => presentation()?.name ?? getToolMetadata(props.toolName).displayName;
  const normalized = () => props.toolName.toLowerCase();
  const isReadGroup = () => normalized() === "read";
  const isSearchGroup = () => ["grep", "search", "find", "ripgrep", "glob"].includes(normalized());
  const isFetchGroup = () => ["webfetch", "fetch", "curl", "wget"].includes(normalized());
  const isSkillGroup = () => isSkillTool(normalized());
  const running = () => props.activities.some((activity) => details()?.isActivityRunning(activity) === true);

  const descriptions = () => {
    const list: string[] = [];
    for (const activity of props.activities) {
      const description = details()?.getToolShortDescription(activity);
      if (description && !list.includes(description)) list.push(description);
    }
    return list;
  };

  const skillEntries = () => {
    const entries: Array<{ name: string; path: string }> = [];
    const toolDetails = details();
    if (!isSkillTool(props.toolName) || !toolDetails) return entries;
    const byName = new Map((props.skills ?? []).map((skill) => [skill.name, skill]));
    for (const activity of props.activities) {
      const metadata = toolDetails.getToolSkillMetadata(activity);
      const name = metadata.name ?? toolDetails.getToolShortDescription(activity);
      if (!name) continue;
      const skill = byName.get(name);
      const rawPath = skill?.path || metadata.directory;
      const path = !rawPath ? "" : isSkillFilePath(rawPath) ? toolDetails.resolveSkillFilePath(rawPath) : "";
      if ((!path && !skill) || entries.some((entry) => entry.name === name && entry.path === path)) continue;
      entries.push({ name, path });
    }
    return entries;
  };

  const readEntries = () => {
    const entries: Array<{ path: string; displayPath: string; offset?: number }> = [];
    const toolDetails = details();
    if (!isReadGroup() || !toolDetails) return entries;
    for (const activity of props.activities) {
      const filePath = toolDetails.getToolFilePath(activity);
      const offset = toolDetails.getToolReadOffset(activity);
      if (!filePath || entries.some((entry) => entry.path === filePath)) continue;
      const displayPath = getRelativeFilePath(filePath, directory());
      if (!displayPath) continue;
      entries.push({ path: filePath, displayPath, offset });
    }
    return entries;
  };

  return (
    <View testID={props.testID} class="w-full min-w-0 flex-row items-center gap-x-1.5 rounded-xl py-1.5 pe-2 ps-px sm:py-1">
      <View class="h-5 shrink-0 flex-row items-center text-tools-icon">{getToolIcon(props.toolName, presentation())}</View>
      <MinDurationShineText
        active={running()}
        minDurationMs={1000}
        class={cx(TOOL_ROW_TITLE_CLASS, "shrink-0 flex-row items-center text-tools-description")}
        title={displayName()}
      >
        <NativeText>{displayName()}</NativeText>
      </MinDurationShineText>
      {isReadGroup()
        ? readEntries().map((entry) => (
            <>
              {props.canOpenImageExpanded && isImageFile(entry.path) ? (
                <Tooltip content={<NativeText>{t("contextTooltips.chat.openImage")}</NativeText>}>
                  <View
                    testID={part(`image-${entry.path}`)}
                    role="button"
                    accessibilityLabel={t("chat.toolPart.openImageExpanded")}
                    class="h-4 w-4 shrink-0 items-center justify-center rounded text-tools-icon opacity-60 hover:opacity-100 focus-visible:opacity-100"
                    onPress={() => details()?.openImage(entry.path)}
                  >
                    <Icon name="fullscreen" class="h-3 w-3" />
                  </View>
                </Tooltip>
              ) : null}
              <View
                testID={part(`file-${entry.path}`)}
                role="button"
                accessibilityLabel={entry.offset ? `${entry.displayPath}:${entry.offset}` : entry.displayPath}
                class={cx("min-w-0 flex-1 flex-row items-center justify-start gap-1 text-tools-description hover:opacity-90", TOOL_ROW_DESCRIPTION_CLASS)}
                onPress={() => details()?.openFile(entry.path, entry.offset)}
              >
                {showToolFileIcons() ? <FileTypeIcon filePath={entry.path} class="h-3.5 w-3.5" /> : null}
                {readFilePath(entry.displayPath, props.animateTailText)}
              </View>
            </>
          ))
        : null}
      {isSearchGroup()
        ? descriptions().map((description) => (
            <View class="min-w-0 flex-1 flex-row" tooltip={rowTooltip(description)}>
              <Text
                variant={props.animateTailText ? "generate-effect" : "static"}
                class={cx("min-w-0 truncate whitespace-nowrap text-tools-title", TOOL_ROW_DESCRIPTION_CLASS)}
              >
                {`"${description}"`}
              </Text>
            </View>
          ))
        : null}
      {isFetchGroup()
        ? descriptions().map((url) => (
            <ChatExternalLink
              href={url}
              class={cx("min-w-0 flex-1 flex-row items-center gap-1.5 underline text-tools-title hover:opacity-90", TOOL_ROW_DESCRIPTION_CLASS)}
              title={url}
            >
              <ExternalLinkFavicon href={url} faviconUrl={props.faviconUrl} />
              <NativeText class="min-w-0 truncate whitespace-nowrap">{url}</NativeText>
            </ChatExternalLink>
          ))
        : null}
      {isSkillGroup()
        ? skillEntries().map((entry, index) => (
            <View
              testID={part(`skill-${index}`)}
              role="button"
              accessibilityLabel={entry.name}
              tooltip={entry.path ? rowTooltip(entry.path) : undefined}
              class="min-w-0 flex-1 hover:opacity-90"
              onPress={() => {
                if (entry.path) details()?.openFile(entry.path);
                else props.onOpenSkillSettings?.(entry.name, directory());
              }}
            >
              <NativeText class={cx("truncate whitespace-nowrap text-start text-tools-title", TOOL_ROW_DESCRIPTION_CLASS)}>{entry.name}</NativeText>
            </View>
          ))
        : null}
      {!isReadGroup() && !isSearchGroup() && !isFetchGroup() && !isSkillGroup() && descriptions().length > 0 ? (
        <Text
          variant={props.animateTailText ? "generate-effect" : "static"}
          class={cx("min-w-0 flex-1 truncate whitespace-nowrap text-tools-title", TOOL_ROW_DESCRIPTION_CLASS)}
        >
          {descriptions().join(" ")}
        </Text>
      ) : null}
    </View>
  );
}
