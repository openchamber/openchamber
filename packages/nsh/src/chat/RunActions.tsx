import { signal, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "../ui/button";
import { Icon } from "../ui/icon";
import { unlessHeldByMenu } from "../ui/dropdown-menu/menu-held-area";
import { RewindMenu } from "../ui/rewind-menu";
import { Tooltip } from "../ui/tooltip";

export type RunRewind = { revert?: (messageId: string, files: boolean) => void; fork: (messageId: string) => void };

const ACTION = "h-6 w-6 text-muted-foreground bg-transparent hover:text-foreground hover:bg-transparent active:bg-transparent focus-visible:bg-transparent";

const REVEAL = "pointer-events-none opacity-0 transition-opacity duration-150 group-hover/subagent-run:opacity-100 has-focus-visible:opacity-100";
const REVEAL_POINTER = "group-hover/subagent-run:pointer-events-auto has-focus-visible:pointer-events-auto";

export function RunActions(props: { messageId: string; rewind: RunRewind; mobile: boolean; testID: string }) {
  const menuOpen = signal(false);
  const place = () => {
    if (props.mobile) return "";
    return `absolute end-0 top-0.5 bg-background ps-2 ${menuOpen() ? "" : `${REVEAL} ${unlessHeldByMenu(REVEAL_POINTER)}`}`;
  };
  return (
    <View testID={props.testID} class={`flex-row items-center justify-end gap-1.5 ${place()}`}>
      <If when={props.rewind.revert}><RewindMenu testID={`${props.testID}-revert`} triggerClass={ACTION} iconClass="size-4" onOpenChange={menuOpen.set}
        onRevert={(files) => props.rewind.revert?.(props.messageId, files)} /></If>
      <Tooltip sideOffset={6} content={<Text>{t("chat.messageBody.actions.fork")}</Text>}>
        <Button testID={`${props.testID}-fork`} variant="ghost" size="icon" class={ACTION} accessibilityLabel={t("chat.messageBody.actions.forkAria")}
          onPress={() => props.rewind.fork(props.messageId)}><Icon name="git-branch" class="size-4" /></Button>
      </Tooltip>
    </View>
  );
}
