import { computed, Text } from "nsh";
import type { JSX } from "nsh";
import type { Session } from "@/lib/opencode/model";
import { isOperatorChildSession } from "@/lib/sessionOperatorChild";
import { sessionsInWorktree } from "@/lib/worktrees/worktreeUse";
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useHeldChildren } from "@/sync/session-children-window";
import { takeOverSessions } from "@/sync/session-take-over";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { Icon } from "./icon";
import { toast } from "./toast";

type ItemSlot = (props: { onSelect?: () => void; children?: JSX.Element }) => JSX.Element;

export type TakeOverWorktreeItemProps = {
  path: string | null;
  Item: ItemSlot;
  iconClassName?: string;
  operatorChildrenInWorktree?: readonly Session[];
  takeOverSessions?: (sessions: readonly Session[]) => Promise<readonly string[]>;
};

const takeOverLive = (sessions: readonly Session[]) =>
  takeOverSessions([...sessions], (session) => resolveGlobalSessionDirectory(session) ?? session.directory ?? null);

export function TakeOverWorktreeItem(props: TakeOverWorktreeItemProps) {
  const activeSessions = select(useGlobalSessionsStore, (state) => state.activeSessions);
  useHook(() => useHeldChildren(props.path ?? false));
  const sessions = computed((): readonly Session[] => {
    if (!props.path) return [];
    return props.operatorChildrenInWorktree ?? sessionsInWorktree(activeSessions(), props.path).filter(isOperatorChildSession);
  });
  const count = computed(() => sessions().length);
  const takeOver = () => {
    const failure = t("sessions.sidebar.session.takeOver.failed");
    void (props.takeOverSessions ?? takeOverLive)(sessions()).then((failed) => {
      if (failed.length > 0) toast.error(failure);
    });
  };
  const Item = props.Item;
  return (
    <If when={count() > 0}>
      <Item onSelect={takeOver}>
        <Icon name="user" class={`text-muted-foreground ${props.iconClassName ?? "size-3.5"}`} />
        <Text class="shrink">
          {count() === 1
            ? t("sessions.sidebar.work.menu.takeOverOne")
            : t("sessions.sidebar.work.menu.takeOverMany", { count: count() })}
        </Text>
      </Item>
    </If>
  );
}
