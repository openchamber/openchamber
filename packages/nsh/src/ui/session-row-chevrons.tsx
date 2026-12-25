import { View } from "nsh";
import type { JSX } from "nsh";

import type { LeadAvatar } from "@/lib/leadAvatar";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { FileTreeChevron } from "./file-tree-row-parts";
import { LeadAvatarIcon } from "./lead-avatar-icon";

type SessionRowChevronProps = {
  expanded: boolean;
  onToggle: () => void;
  testID?: string;
};

const toggleLabel = (expanded: boolean) => (expanded
  ? t("sessions.sidebar.session.subsessions.collapse")
  : t("sessions.sidebar.session.subsessions.expand"));

export function SessionTreeChevron(props: SessionRowChevronProps) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={toggleLabel(props.expanded)}
      accessibilityState={{ expanded: props.expanded }}
      class="h-3.5 w-3.5 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:bg-interactive-hover"
      onPress={() => props.onToggle()}
    >
      <FileTreeChevron expanded={props.expanded} />
    </View>
  );
}

export function SessionLeadToggle(props: SessionRowChevronProps) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={toggleLabel(props.expanded)}
      accessibilityState={{ expanded: props.expanded }}
      class="absolute inset-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:text-foreground focus-visible:bg-interactive-hover"
      onPress={() => props.onToggle()}
    >
      <FileTreeChevron expanded={props.expanded} />
    </View>
  );
}

export type SessionLeadSlotProps = {
  sessionId: string;
  avatar: LeadAvatar;
  chevron: JSX.Element | null;
  alwaysShowActions: boolean;
  testID?: string;
};

export function SessionLeadSlot(props: SessionLeadSlotProps) {
  const flag = () => (
    <LeadAvatarIcon
      sessionId={props.sessionId}
      avatar={props.avatar}
      class="h-3.5 w-3.5"
      role="img"
      aria-label={t("sessions.sidebar.session.leadMark")}
      aria-hidden={false}
    />
  );
  return () => {
    const chevron = props.chevron;
    if (!chevron) {
      return <View testID={props.testID} class="h-3.5 w-3.5 shrink-0 items-center justify-center">{flag()}</View>;
    }
    return (
      <View testID={props.testID} class="relative h-3.5 w-3.5 shrink-0 items-center justify-center">
        <View
          testID={props.testID ? `${props.testID}-flag` : undefined}
          class={cx("items-center justify-center", !props.alwaysShowActions && "group-hover:opacity-0 group-has-focus-visible:opacity-0")}
        >
          {flag()}
        </View>
        <View
          testID={props.testID ? `${props.testID}-chevron` : undefined}
          class={cx("absolute inset-0 items-center justify-center opacity-0", !props.alwaysShowActions && "group-hover:opacity-100 group-has-focus-visible:opacity-100")}
        >
          {chevron}
        </View>
      </View>
    );
  };
}
