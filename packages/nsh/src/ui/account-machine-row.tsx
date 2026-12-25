import { Text, View } from "nsh";

import type { AccountMachine } from "@/lib/locations/machine-work-api";

import { t } from "../lib/i18n";
import { AccountWindowNotice } from "./account-window-notice";
import type { AccountWindowAction as AccountWindowNoticeAction } from "./account-window-notice";
import { Button } from "./button";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { MachineAccountMenuItems, MachineAccountNotice } from "./machine-account-facts";
import type { MachineAccount } from "./machine-account-facts";
import { Spinner } from "./spinner";

export type AccountWindowAction = AccountWindowNoticeAction & { open: () => void; disabled: boolean };

export type AccountMachineRowProps = {
  machine: Pick<AccountMachine, "name" | "serverId" | "state" | "error">;
  busy?: boolean;
  onConnect?: () => void;
  accountWindow?: AccountWindowAction | null;
  account?: MachineAccount;
  isMobile?: boolean;
  testID?: string;
};

const STATE_KEY = {
  connecting: "machineWork.accountMachines.connecting",
  "not-connected": "machineWork.accountMachines.notConnected",
  offline: "machineWork.accountMachines.notConnected",
  "needs-keys": "machineWork.accountMachines.needsKeys",
  failed: "machineWork.accountMachines.failed",
  removed: "machineWork.accountMachines.removed",
  "no-route": "machineWork.accountMachines.noRoute",
} as const;

const CONNECTABLE = new Set<AccountMachine["state"]>(["not-connected", "failed", "offline", "removed"]);

export function AccountMachineRow(props: AccountMachineRowProps) {
  const testID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  return () => {
    const { machine } = props;
    const state = machine.state;
    if (state === "connected" || state === "not-a-server") return null;
    const canConnect = CONNECTABLE.has(state) && machine.serverId !== null;
    const accountWindow = props.accountWindow;
    return (
      <View testID={props.testID} class="min-w-0 flex-col gap-3 rounded-[12px] bg-oc-tile p-3.5">
        <View class="flex-row items-start gap-2">
          <View class="min-w-0 flex-1 gap-0.5">
            <View class="min-h-7 min-w-0 flex-row items-center gap-1.5">
              <Icon name="server" class="size-4 shrink-0 text-muted-foreground" />
              <Text class="min-w-0 truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium">{machine.name}</Text>
              {state === "connecting" ? <Spinner class="size-3.5" /> : null}
            </View>
            <Text testID={testID("state")} class="truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
              {machine.error ? `${t(STATE_KEY[state])} · ${machine.error}` : t(STATE_KEY[state])}
            </Text>
            <AccountWindowNotice action={accountWindow} name={machine.name} />
          </View>
          {canConnect && props.onConnect ? (
            <Button
              testID={testID("connect")}
              size="xs"
              variant="outline"
              class="shrink-0 font-normal"
              disabled={props.busy}
              onPress={props.onConnect}
              accessibilityLabel={t("machineWork.accountMachines.connect")}
            >
              {props.busy ? <Spinner class="size-3" /> : null}
              <Text>{t("machineWork.accountMachines.connect")}</Text>
            </Button>
          ) : null}
          {accountWindow || props.account ? (
            <DropdownMenu
              testID={testID("menu")}
              align="end"
              trigger={(
                <Button
                  testID={testID("actions")}
                  size={props.isMobile ? "icon" : "xs"}
                  variant="ghost"
                  class="-me-1.5 shrink-0"
                  accessibilityLabel={t("settings.machines.actions", { name: machine.name })}
                >
                  <Icon name="more" class="size-4" />
                </Button>
              )}
            >
              {accountWindow ? (
                <DropdownMenuItem testID={testID("switch-window")} disabled={accountWindow.disabled} onSelect={accountWindow.open} label={t("settings.machines.window.switch")} />
              ) : null}
              {accountWindow && props.account ? <DropdownMenuSeparator /> : null}
              <MachineAccountMenuItems account={props.account} />
            </DropdownMenu>
          ) : null}
        </View>
        <MachineAccountNotice account={props.account} />
      </View>
    );
  };
}
