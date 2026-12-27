import { Text, View } from "nsh";

import { accountDevicesUrl as resolveDevicesUrl } from "@/lib/account/accountDevicesUrl";

import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import { Button } from "./button";
import { DropdownMenuItem, DropdownMenuLabel } from "./dropdown-menu/dropdown-menu";

export type MachineAccount = { siteUrl: string; hasKeys: boolean };

export type MachineAccountNoticeProps = {
  account?: MachineAccount | null;
  pending?: boolean;
  onSetUp?: () => void;
  testID?: string;
};

export type MachineAccountMenuItemsProps = {
  account?: MachineAccount | null;
  accountDevicesUrl?: string;
  openExternalUrl?: (url: string) => void;
  testID?: string;
};

const NOTICE = "min-h-7 flex-row flex-wrap items-center justify-between gap-x-2 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";

export function MachineAccountNotice(props: MachineAccountNoticeProps) {
  return () => {
    const { account, pending, onSetUp, testID } = props;
    if (account === undefined) return pending ? <View testID={testID} accessibilityElementsHidden class={NOTICE} /> : null;
    return (
      <View testID={testID} class={NOTICE}>
        <Text class="max-w-full">{t(account ? "settings.machines.account.inAccount" : "settings.machines.account.notInAccount")}</Text>
        {account === null && onSetUp ? (
          <Button
            testID={testID ? `${testID}-setup` : undefined}
            size="xs"
            variant="ghost"
            class="-me-1.5 font-normal text-foreground focus-visible:bg-interactive-hover"
            onPress={onSetUp}
            label={t("machineWork.account.menu")}
          />
        ) : null}
      </View>
    );
  };
}

export function MachineAccountMenuItems(props: MachineAccountMenuItemsProps) {
  const openDevices = async () => {
    const { account, accountDevicesUrl, openExternalUrl = openUrl } = props;
    if (!account) return;
    try {
      const url = new URL(accountDevicesUrl ?? resolveDevicesUrl(account.siteUrl));
      if (url.protocol === "https:" || url.protocol === "http:") await openExternalUrl(url.href);
    } catch {
      return;
    }
  };

  return () => {
    const { account, testID } = props;
    if (!account) return null;
    const label = t("settings.machines.account.inAccount");
    const remove = t("settings.machines.account.remove");
    return (
      <>
        <DropdownMenuLabel
          testID={testID ? `${testID}-label` : undefined}
          label={account.hasKeys ? `${label} · ${t("settings.machines.account.hasKeys")}` : label}
        />
        <DropdownMenuItem
          testID={testID ? `${testID}-remove` : undefined}
          onSelect={openDevices}
          accessibilityLabel={remove}
          label={remove}
        />
      </>
    );
  };
}
