import { Text, View } from "nsh";
import type { RowGuestMark } from "@/lib/guests/marks";
import type { RowPlace } from "@/components/session/sidebar/types";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { GuestRowMarkLines } from "./guest-row-marks";
import { Icon } from "./icon";
import { SidebarRefLinks } from "./sidebar-ref-links";
import type { SidebarRefLink } from "./sidebar-ref-links";

export type SessionRefLine = SidebarRefLink;

export type SessionRowTooltipBodyProps = {
  sessionTitle: string;
  updatedLabel: string;
  compactUpdatedLabel: string;
  projectLabel: string | null;
  branchLabel: string | null;
  branchPlace: RowPlace | null;
  machineName: string | null;
  branchPrIconColor: string | undefined;
  refLines: readonly SessionRefLine[];
  trackerDirectory: string | null;
  guestMarks: readonly RowGuestMark[];
  recap: string | null;
  testID?: string;
};

const prTint = (color: string | undefined) => {
  switch (color) {
    case "var(--pr-draft)":
      return "text-pr-draft";
    case "var(--pr-open)":
      return "text-pr-open";
    case "var(--pr-blocked)":
      return "text-pr-blocked";
    case "var(--pr-merged)":
      return "text-pr-merged";
    case "var(--pr-closed)":
      return "text-pr-closed";
    default:
      return null;
  }
};

export function SessionRowTooltipBody(props: SessionRowTooltipBodyProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return (
    <View testID={props.testID} class="min-w-44 gap-1.5 text-[12px] leading-[16px]">
      <View class="flex-row items-center justify-between gap-3">
        <Text testID={part("title")} class="min-w-0 shrink truncate font-medium text-foreground">
          {props.sessionTitle}
        </Text>
        <Text testID={part("updated")} accessibilityDescription={props.updatedLabel} class="shrink-0 text-muted-foreground">
          {props.compactUpdatedLabel}
        </Text>
      </View>
      {props.projectLabel ? (
        <View testID={part("project")} class="min-w-0 flex-row items-center gap-1.5 text-muted-foreground">
          <Icon name="folder" class="h-3 w-3 shrink-0" />
          <Text class="min-w-0 shrink truncate">{props.projectLabel}</Text>
        </View>
      ) : null}
      {props.branchLabel ? (
        <View testID={part("branch")} class="min-w-0 flex-row items-center gap-1.5 text-muted-foreground">
          {props.branchPlace === "space" ? (
            <View role="image" accessibilityLabel={t("sessions.sidebar.group.space")}>
              <Icon name="instance" class="h-3 w-3 shrink-0" />
            </View>
          ) : (
            <View class={cx("shrink-0", prTint(props.branchPrIconColor))}>
              <Icon name="git-branch" class="h-3 w-3 shrink-0" />
            </View>
          )}
          <Text class="min-w-0 shrink truncate">{props.branchLabel}</Text>
        </View>
      ) : null}
      {props.branchPlace === "machine" && props.machineName ? (
        <View testID={part("machine")} class="min-w-0 flex-row items-center gap-1.5 text-muted-foreground">
          <View role="image" accessibilityLabel={t("sessions.sidebar.group.machine")}>
            <Icon name="server" class="h-3 w-3 shrink-0" />
          </View>
          <Text class="min-w-0 shrink truncate">{props.machineName}</Text>
        </View>
      ) : null}
      {props.refLines.length > 0 ? <SidebarRefLinks items={props.refLines} directory={props.trackerDirectory} /> : null}
      {props.guestMarks.length > 0 ? <GuestRowMarkLines marks={props.guestMarks} /> : null}
      {props.recap ? (
        <Text testID={part("recap")} class="min-w-0 line-clamp-4 text-muted-foreground">
          {props.recap}
        </Text>
      ) : null}
    </View>
  );
}
