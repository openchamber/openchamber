import { Image, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { icons } from "./icons";
import type { IconName } from "./icons";
import { TooltipContent } from "./tooltip";

export type HeaderPlaceMarkProps = {
  directory: string | null;
  branch: string | null;
  draft: boolean;
  spaceName?: string | null;
  nodeId?: string | null;
  nodeMark?: { name: string } | null;
  folderGone?: boolean;
  testID?: string;
};

type PlaceMarkProps = {
  testID?: string;
  icon: IconName;
  label: string;
  title?: string;
  draft?: boolean;
  direction?: "auto" | "ltr";
  warning?: boolean;
};

function PlaceMark(props: PlaceMarkProps) {
  return (
    <View
      testID={props.testID}
      class="flex-row min-w-0 shrink items-center gap-0.5"
      tooltip={props.title ? <TooltipContent delay={500}><Text>{props.title}</Text></TooltipContent> : undefined}
    >
      <Image
        testID={props.testID ? `${props.testID}-icon` : undefined}
        src={icons[props.icon]}
        class={`shrink-0 tint-current ${props.draft ? "size-3.5" : "size-3"} ${props.warning ? "text-status-warning" : "text-muted-foreground"}`}
        accessibilityElementsHidden
      />
      <Text
        class={`min-w-0 shrink truncate ${props.warning ? "text-status-warning" : props.draft ? "text-muted-foreground" : ""}`}
        style={{ writingDirection: props.direction }}
        accessibilityDescription={props.title}
      >
        {props.label}
      </Text>
    </View>
  );
}

export function HeaderPlaceMark(props: HeaderPlaceMarkProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const folderGone = () => !props.draft && Boolean(props.directory && props.folderGone);
  return () => props.spaceName ? (
    <PlaceMark
      testID={id("space")}
      icon="instance"
      label={props.spaceName}
      direction="auto"
      draft={props.draft}
      title={t("sessions.sidebar.group.space")}
    />
  ) : (
    <>
      {props.nodeId != null ? (
        <PlaceMark
          testID={id("machine")}
          icon="server"
          label={props.nodeMark?.name || t("sessions.sidebar.grouping.machineUnnamed")}
          direction="auto"
          draft={props.draft}
          title={t("sessions.sidebar.group.machine")}
        />
      ) : null}
      {props.branch && !folderGone() ? (
        <PlaceMark testID={id("branch")} icon="git-branch" label={props.branch} direction="ltr" draft={props.draft} />
      ) : null}
      {folderGone() ? (
        <PlaceMark testID={id("gone")} icon="alert" label={t("sessions.folderGone.mark")} warning />
      ) : null}
    </>
  );
}
