import { View } from "nsh";

import type { SessionNode } from "@/components/session/sidebar/types";
import { useCollapsedSessionActivityState, type CollapsedActivityState } from "@/components/session/sidebar/sessions/collapsedActivityState";

import { t } from "../lib/i18n";
import { useHook } from "../state/hooks/use-hook";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { RowMarkTooltip } from "./row-mark-tooltip";
import { SessionActivityIndicator } from "./session-activity-indicator";

export type CollapsedActivityIndicatorProps = {
  state: Exclude<CollapsedActivityState, null>;
  className?: string;
  testID?: string;
};

export function CollapsedActivityIndicator(props: CollapsedActivityIndicatorProps) {
  return () => {
    const state = props.state;
    if (state === "permission" || state === "form") {
      const label = state === "permission"
        ? t("sessions.sidebar.session.status.permissionRequired")
        : t("sessions.sidebar.session.status.questionPending");
      return (
        <RowMarkTooltip label={label}>
          <View
            testID={props.testID}
            role="image"
            accessibilityLabel={label}
            class={cx("shrink-0 flex-row items-center text-status-warning", props.className)}
          >
            <Icon name={state === "permission" ? "shield" : "question"} class="h-3 w-3" />
          </View>
        </RowMarkTooltip>
      );
    }
    return (
      <SessionActivityIndicator
        testID={props.testID}
        state={state === "active" ? "running" : state === "failed" ? "failed" : "unread"}
        className={props.className}
        tooltip
      />
    );
  };
}

export type CollapsedSessionActivityIndicatorProps = {
  nodes: readonly SessionNode[];
  blockingSessionIds?: readonly string[];
  state?: CollapsedActivityState;
  testID?: string;
};

export function CollapsedSessionActivityIndicator(props: CollapsedSessionActivityIndicatorProps) {
  const derived = useHook(() => useCollapsedSessionActivityState({
    nodes: props.nodes,
    blockingSessionIds: props.blockingSessionIds,
    enabled: props.state === undefined,
  }));
  return () => {
    const resolved = props.state !== undefined ? props.state : derived();
    if (!resolved) return null;
    return <CollapsedActivityIndicator testID={props.testID} state={resolved} />;
  };
}
