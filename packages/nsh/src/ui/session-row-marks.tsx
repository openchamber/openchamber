import { Image, View } from "nsh";
import type { ViewRef } from "nsh";

import type { SessionGoalPayload } from "@/lib/sessionGoalMetadata";
import { sessionGoalMarkLabelKey, sessionGoalStatusColor } from "@/lib/sessionGoalPresentation";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { icons } from "./icons";
import { SidebarRowMarkTooltip } from "./sidebar-row-mark-tooltip";

type MarkProps = { testID?: string };

type RowMarkProps = MarkProps & {
  label: string;
  icon: IconName;
  className?: string;
  iconClass?: string;
  role?: "image";
  onOpen?: (target: ViewRef) => void;
};

function RowMark(props: RowMarkProps) {
  let target: ViewRef | undefined;
  return (
    <SidebarRowMarkTooltip
      testID={props.testID && `${props.testID}-tooltip`}
      label={props.label}
      onPress={props.onOpen ? () => { if (target) props.onOpen?.(target); } : undefined}
      renderTrigger={(bindings) => (
        <View
          {...bindings}
          ref={(node) => { target = node; }}
          testID={props.testID}
          role={props.onOpen ? "button" : props.role}
          accessibilityLabel={props.label}
          focusable={Boolean(props.onOpen)}
          hitSlop={props.onOpen ? 4 : undefined}
          class={`flex-row shrink-0 items-center ${props.onOpen ? "relative cursor-pointer rounded-[4px] focus-visible:ring-2 focus-visible:ring-ring focus-visible:bg-interactive-hover" : ""} ${props.className ?? ""}`}
        >
          <Icon name={props.icon} class={props.iconClass ?? "size-3"} />
        </View>
      )}
    />
  );
}

export function SessionGoalMark(props: MarkProps & { goal: SessionGoalPayload }) {
  return (
    <RowMark
      testID={props.testID}
      label={t(sessionGoalMarkLabelKey[props.goal.status])}
      icon="target"
      className={`text-${sessionGoalStatusColor[props.goal.status].slice(6, -1)}`}
    />
  );
}

export function PinnedMark(props: MarkProps) {
  return <RowMark testID={props.testID} label={t("sessions.sidebar.session.status.pinned")} icon="pushpin" className="text-muted-foreground" />;
}

export function FolderGoneMark(props: MarkProps & {
  directory: string | null | undefined;
  folderGoneLabel?: string | null;
}) {
  return () => {
    const label = props.folderGoneLabel;
    return label
      ? <RowMark testID={props.testID} label={label} icon="alert" className="text-status-warning" role="image" />
      : null;
  };
}

export function HubOwnedMark(props: MarkProps & { hub: string }) {
  return <RowMark testID={props.testID} label={t("sessions.sidebar.session.fromHub", { hub: props.hub })} icon="server" className="text-muted-foreground" />;
}

export function SessionActionSpinner(props: MarkProps & { aiRenaming: boolean }) {
  return (
    <Image
      testID={props.testID}
      src={icons["loader-4"]}
      class="size-3 shrink-0 tint-current animate-spin text-status-info"
      accessibilityElementsHidden
      accessibilityLabel={props.aiRenaming ? t("sessions.aiRename.generating") : t("sessions.sidebar.session.status.movingToWorktree")}
    />
  );
}

export function DoneHintMark(props: MarkProps & { className?: string }) {
  return (
    <RowMark
      testID={props.testID}
      label={t("sessions.sidebar.session.work.doneSuggested")}
      icon="check"
      iconClass="size-3.5"
      className={`text-muted-foreground ${props.className ?? ""}`}
    />
  );
}

type PendingRequestBadgeKind = "permission" | "form";

const PENDING_REQUEST_BADGES = [
  { kind: "permission", icon: "shield", labelKey: "sessions.sidebar.session.status.permissionRequired", openLabelKey: "sessions.sidebar.session.status.permissionRequiredOpen" },
  { kind: "form", icon: "question", labelKey: "sessions.sidebar.session.status.questionPending", openLabelKey: "sessions.sidebar.session.status.questionPendingOpen" },
] as const;

export function PendingRequestBadges(props: MarkProps & {
  hasPermission: boolean;
  hasForm: boolean;
  onOpen?: (kind: PendingRequestBadgeKind, target: ViewRef) => void;
}) {
  return PENDING_REQUEST_BADGES.map(({ kind, icon, labelKey, openLabelKey }) => () => (
    (kind === "permission" ? props.hasPermission : props.hasForm) ? (
      <RowMark
        testID={props.testID && `${props.testID}-${kind}`}
        label={t(props.onOpen ? openLabelKey : labelKey)}
        icon={icon}
        className="text-status-warning"
        onOpen={props.onOpen ? (target) => props.onOpen?.(kind, target) : undefined}
      />
    ) : null
  ));
}
