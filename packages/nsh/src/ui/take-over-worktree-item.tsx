import { Text } from "nsh";
import type { JSX } from "nsh";
import type { Session } from "@/lib/opencode/model";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { toast } from "./toast";

type ItemSlot = (props: { className?: string; onClick?: () => void; children?: JSX.Element }) => JSX.Element;

export type TakeOverWorktreeItemProps = {
  path: string | null;
  Item: ItemSlot;
  iconClassName?: string;
  operatorChildrenInWorktree?: readonly Session[];
  takeOverSessions?: (sessions: readonly Session[]) => Promise<readonly string[]>;
};

export function TakeOverWorktreeItem(props: TakeOverWorktreeItemProps) {
  return () => {
    const sessions = props.operatorChildrenInWorktree;
    if (!props.path || !sessions?.length) return null;
    const Item = props.Item;
    return (
      <Item onClick={() => {
        const failure = t("sessions.sidebar.session.takeOver.failed");
        void props.takeOverSessions?.(sessions).then((failed) => {
          if (failed.length > 0) toast.error(failure);
        });
      }}>
        <Icon name="user" class={`text-muted-foreground ${props.iconClassName ?? "size-3.5"}`} />
        <Text class="shrink">
          {sessions.length === 1
            ? t("sessions.sidebar.work.menu.takeOverOne")
            : t("sessions.sidebar.work.menu.takeOverMany", { count: sessions.length })}
        </Text>
      </Item>
    );
  };
}
