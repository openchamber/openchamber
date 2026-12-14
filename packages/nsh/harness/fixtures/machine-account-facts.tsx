import { host, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { DropdownMenu } from "../../src/ui/dropdown-menu/dropdown-menu";
import { MenuDisabledReason } from "../../src/ui/dropdown-menu/menu-availability";
import { MachineAccountMenuItems, MachineAccountNotice } from "../../src/ui/machine-account-facts";
import {
  machineAccountFactsLocale,
  machineAccountFactsMenuStates,
  machineAccountFactsStates,
} from "../../src/ui/machine-account-facts.states";
import { probe } from "../probe";

function NoticeFrame({ state }: { state: typeof machineAccountFactsStates[number] }) {
  const { id, width, direction, props, withSetup } = state;
  const setup = signal(false);
  return (
    <View testID={`${id}-frame`} style={{ width, direction: direction ?? "ltr" }} class="relative">
      <MachineAccountNotice {...props} testID={id} onSetUp={withSetup ? () => { probe(`${id}:setup`)(); setup.set(true); } : undefined} />
      {setup() ? <View testID={`${id}-activated`} class="absolute start-0 top-0 size-1" /> : null}
    </View>
  );
}

export function MachineAccountNoticeFixture() {
  void showLocale(machineAccountFactsLocale);
  const initial = host.params.state;
  const notices = machineAccountFactsStates.filter(({ id }) => !initial || initial === id);
  const menus = machineAccountFactsMenuStates.filter(({ id }) => !initial || initial === id);
  return (
    <View class="self-start">
      {locale() === machineAccountFactsLocale ? (
        <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
          {notices.map((state) => <NoticeFrame state={state} />)}
          {menus.map(({ id, account, defaultOpen, disabled }) => {
            const items = (
              <MachineAccountMenuItems
                account={account}
                openExternalUrl={host.params.nativeOpener === "true" ? undefined : (url) => probe(`${id}:open:${url}`)()}
                testID={id}
              />
            );
            return (
              <View testID={id} class="w-[420px] items-start" style={{ minHeight: defaultOpen ? 104 : 0 }}>
                {account ? (
                  <DropdownMenu
                    defaultOpen={defaultOpen}
                    trigger={<Button testID={`${id}-trigger`} variant="ghost" size="xs" label={t("settings.machines.account.inAccount")} />}
                    onOpenChange={(open) => probe(`${id}:${open ? "opened" : "closed"}`)()}
                  >
                    <MenuDisabledReason.Provider value={() => disabled ? "disabled" : null}>
                      {items}
                    </MenuDisabledReason.Provider>
                  </DropdownMenu>
                ) : items}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
