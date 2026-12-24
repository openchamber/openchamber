import { Image, Text, View } from "nsh";
import { Tooltip } from "nsh/base";

import { formatDirectoryName } from "@/lib/directoryDisplay";

import { t } from "../lib/i18n";
import { icons } from "./icons";

export type FolderGonePaneProps = {
  directory: string;
  directoryName?: string;
  nodeId?: string | null;
  machineName?: string | null;
  testID?: string;
};

export function FolderGonePane(props: FolderGonePaneProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const title = () => t("sessions.folderGone.panelTitle");
  const name = () => props.directoryName || formatDirectoryName(props.directory);
  const body = () => props.nodeId
    ? t("sessions.folderGone.panelBodyOnMachine", {
        name: name(),
        machine: props.machineName || t("sessions.sidebar.group.machine"),
      })
    : t("sessions.folderGone.panelBody", { name: name() });

  return (
    <View
      testID={props.testID}
      role="group"
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${title()} ${body()}`}
      accessibilityDescription={props.directory || undefined}
      class="h-full w-full flex-col items-center justify-center gap-2 p-6 antialiased"
    >
      <Image
        testID={id("icon")}
        src={icons.alert}
        accessibilityElementsHidden
        class="size-6 shrink-0 tint-current text-status-warning"
      />
      <Text testID={id("title")} class="max-w-full text-center text-[14px] leading-[20px] text-foreground">
        {title()}
      </Text>
      <Text
        testID={id("body")}
        focusable={false}
        class="max-w-sm text-center text-[12px] leading-[17px] text-muted-foreground"
        tooltip={props.directory ? (
          <Tooltip testID={id("path")} placement="top" delay={500} class="rounded-md bg-popover px-2 py-1 text-popover-foreground">
            <Text style={{ direction: "ltr", writingDirection: "ltr" }}>{props.directory}</Text>
          </Tooltip>
        ) : undefined}
      >
        {body()}
      </Text>
    </View>
  );
}
