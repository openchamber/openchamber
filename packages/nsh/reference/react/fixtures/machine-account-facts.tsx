import { useLayoutEffect, useState } from "react";

import { MachineAccountMenuItems, MachineAccountNotice } from "@/components/sections/machines/MachineAccountFacts";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MenuDisabledReason } from "@/components/ui/menu-disabled-reason";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/de";

import {
  machineAccountFactsLocale,
  machineAccountFactsMenuStates,
  machineAccountFactsStates,
} from "../../../src/ui/machine-account-facts.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of machineAccountFactsStates) {
    const row = root.querySelector(`[data-testid="${id}-frame"] > div`);
    row?.setAttribute("data-testid", id);
    row?.querySelector("button")?.setAttribute("data-testid", `${id}-setup`);
  }
}

function tagItems(popup: HTMLElement | null, id: string) {
  popup?.querySelector('[data-slot="dropdown-menu-label"]')?.setAttribute("data-testid", `${id}-label`);
  popup?.querySelector('[role="menuitem"]')?.setAttribute("data-testid", `${id}-remove`);
}

function MenuFrame({ id, account, defaultOpen, disabled }: (typeof machineAccountFactsMenuStates)[number]) {
  const { t } = useI18n();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  return (
    <div data-testid={id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", width: 420, minHeight: defaultOpen ? 104 : undefined }}>
      {account ? (
        <DropdownMenu defaultOpen={defaultOpen} modal={false}>
          <DropdownMenuTrigger asChild>
            <Button ref={setAnchor} data-testid={`${id}-trigger`} variant="ghost" size="xs">{t("settings.machines.account.inAccount")}</Button>
          </DropdownMenuTrigger>
          {anchor ? (
            <DropdownMenuContent ref={(popup) => { tagItems(popup, id); }} anchor={anchor} align="start">
              <MenuDisabledReason.Provider value={disabled ? "disabled" : null}>
                <MachineAccountMenuItems account={account} />
              </MenuDisabledReason.Provider>
            </DropdownMenuContent>
          ) : null}
        </DropdownMenu>
      ) : <MachineAccountMenuItems account={account} />}
    </div>
  );
}

function FixtureRows() {
  const initial = location.hash.slice(1);
  const notices = machineAccountFactsStates.filter(({ id }) => !initial || initial === id);
  const menus = machineAccountFactsMenuStates.filter(({ id }) => !initial || initial === id);
  return (
    <div data-slot="dialog-content" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {notices.map((state) => <NoticeFrame key={state.id} state={state} />)}
      {menus.map((state) => <MenuFrame key={state.id} {...state} />)}
    </div>
  );
}

function NoticeFrame({ state }: { state: typeof machineAccountFactsStates[number] }) {
  const { id, width, direction, props, withSetup } = state;
  const [setup, setSetup] = useState(false);
  return (
    <div dir={direction ?? "ltr"} data-testid={`${id}-frame`} style={{ width, position: "relative" }}>
      <MachineAccountNotice {...props} onSetUp={withSetup ? () => setSetup(true) : undefined} />
      {setup ? <div data-testid={`${id}-activated`} style={{ width: 4, height: 4, position: "absolute", insetInlineStart: 0, top: 0 }} /> : null}
    </div>
  );
}

export function MachineAccountNoticeFixture() {
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: machineAccountFactsLocale, dictionary: dict });
    const bridge = Object.getOwnPropertyDescriptor(window, "__OPENCHAMBER_DESKTOP__");
    Object.defineProperty(window, "__OPENCHAMBER_DESKTOP__", {
      configurable: true,
      value: { openExternal: async () => undefined },
    });
    return () => {
      useI18nStore.setState({ locale, dictionary });
      if (bridge) Object.defineProperty(window, "__OPENCHAMBER_DESKTOP__", bridge);
      else Reflect.deleteProperty(window, "__OPENCHAMBER_DESKTOP__");
    };
  }, []);
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <FixtureRows />
    </I18nProvider>
  );
}
