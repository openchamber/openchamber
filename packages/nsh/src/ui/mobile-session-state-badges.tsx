import { Image, View } from "nsh";

import type { PendingRequests } from "@/apps/usePendingRequests";
import type { Session } from "@/lib/opencode/model";
import { getSessionGoal } from "@/lib/sessionGoalMetadata";
import type { SessionGoalStatus } from "@/lib/sessionGoalMetadata";
import { sessionGoalMarkLabelKey } from "@/lib/sessionGoalPresentation";
import type { BlockingRequestKind } from "@/sync/session-request-hooks";

import { direction, t } from "../lib/i18n";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { icons } from "./icons";

type GoalGlyphProps = { session: Session; testID?: string };
type PendingBadgesProps = PendingRequests & { testID?: string };
type PendingBadgeButtonsProps = PendingBadgesProps & { onOpen: (kind: BlockingRequestKind) => void };

const GOAL_TINT = {
  active: "text-status-info",
  paused: "text-surface-muted-foreground",
  blocked: "text-status-warning",
  budgetLimited: "text-status-warning",
  complete: "text-status-success",
} satisfies Record<SessionGoalStatus, string>;

const BADGES = {
  permission: {
    icon: "shield",
    label: "sessions.sidebar.session.status.permissionRequired",
    buttonLabel: "sessions.sidebar.session.status.permissionRequiredOpen",
  },
  form: {
    icon: "question",
    label: "sessions.sidebar.session.status.questionPending",
    buttonLabel: "sessions.sidebar.session.status.questionPendingOpen",
  },
} as const;

export function MobileSessionGoalGlyph(props: GoalGlyphProps) {
  return () => {
    const goal = getSessionGoal(props.session);
    if (!goal) return null;
    return (
      <Image
        testID={props.testID}
        src={icons.target}
        class={`size-3.5 shrink-0 tint-current ${GOAL_TINT[goal.status]}`}
        accessibilityLabel={t(sessionGoalMarkLabelKey[goal.status])}
        accessibilityElementsHidden
      />
    );
  };
}

function PendingBadge(props: {
  kind: BlockingRequestKind;
  testID?: string;
  hasNeighbor?: boolean;
  onOpen?: (kind: BlockingRequestKind) => void;
}) {
  const badge = () => BADGES[props.kind];
  const hitSlop = () => {
    const start = props.kind === "form" && props.hasNeighbor ? 3 : 8;
    const end = props.kind === "permission" && props.hasNeighbor ? 3 : 8;
    const rtl = direction() === "rtl";
    return { top: 12, bottom: 12, left: rtl ? end : start, right: rtl ? start : end };
  };
  return (
    <View
      testID={props.testID && `${props.testID}-${props.kind}`}
      class={`size-3 shrink-0 items-center text-status-warning ${props.onOpen ? `rounded-[4px] ${FOCUS_FILL}` : ""}`}
      role={props.onOpen ? "button" : undefined}
      accessibilityLabel={t(props.onOpen ? badge().buttonLabel : badge().label)}
      hitSlop={props.onOpen ? hitSlop() : undefined}
      onPress={props.onOpen ? () => props.onOpen?.(props.kind) : undefined}
    >
      <Icon name={badge().icon} class="size-3" />
    </View>
  );
}

export function MobileSessionPendingBadges(props: PendingBadgesProps) {
  return (
    <>
      {props.hasPermission ? <PendingBadge kind="permission" testID={props.testID} /> : null}
      {props.hasForm ? <PendingBadge kind="form" testID={props.testID} /> : null}
    </>
  );
}

export function MobileSessionPendingBadgeButtons(props: PendingBadgeButtonsProps) {
  return (
    <>
      {props.hasPermission ? (
        <PendingBadge kind="permission" testID={props.testID} hasNeighbor={props.hasForm} onOpen={props.onOpen} />
      ) : null}
      {props.hasForm ? (
        <PendingBadge kind="form" testID={props.testID} hasNeighbor={props.hasPermission} onOpen={props.onOpen} />
      ) : null}
    </>
  );
}
