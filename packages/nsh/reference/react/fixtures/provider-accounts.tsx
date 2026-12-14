import * as React from "react";

import { ProviderAccounts } from "@/components/sections/providers/ProviderAccounts";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { providerAccountsStates } from "../../../src/ui/provider-accounts.states";

const noop = () => undefined;

const BUTTON_PARTS: [RegExp, string][] = [
  [/^Use /, "use"],
  [/^Actions for /, "menu-trigger"],
  [/^Check and renew /, "check-renew"],
];

function tagRows(root: HTMLElement) {
  for (const state of providerAccountsStates) {
    const list = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!list) continue;
    list.setAttribute("data-testid", state.id);
    Array.from(list.children).forEach((row, index) => {
      const connection = state.connections[index];
      if (!connection) return;
      const rowID = connection.type === "env" ? `${state.id}-env-${connection.name}` : `${state.id}-${connection.id}`;
      row.setAttribute("data-testid", rowID);
      const texts = row.querySelector(".min-w-0.flex-1");
      texts?.lastElementChild?.setAttribute("data-testid", `${rowID}-subtitle`);
      const pill = texts?.querySelector(".rounded-full");
      pill?.setAttribute("data-testid", `${rowID}-active`);
      for (const button of Array.from(row.querySelectorAll("button"))) {
        const label = button.getAttribute("aria-label") ?? "";
        const text = button.textContent ?? "";
        const part = label.startsWith("Sign in again to ")
          ? (text === "Sign in" ? "sign-in" : "sign-in-again")
          : BUTTON_PARTS.find(([pattern]) => pattern.test(label))?.[1];
        if (part) button.setAttribute("data-testid", `${rowID}-${part}`);
      }
    });
  }
}

function tagMenu(root: HTMLElement) {
  const trigger = root.querySelector('button[aria-expanded="true"][data-testid$="-menu-trigger"]');
  const rowID = trigger?.getAttribute("data-testid")?.replace(/-menu-trigger$/, "");
  const menu = document.querySelector('[role="menu"]');
  if (!rowID || !menu) return;
  menu.setAttribute("data-testid", `${rowID}-menu`);
  for (const item of Array.from(menu.querySelectorAll('[role="menuitem"]'))) {
    const text = item.textContent ?? "";
    if (text === "Rename") item.setAttribute("data-testid", `${rowID}-menu-rename`);
    if (text === "Remove") item.setAttribute("data-testid", `${rowID}-menu-remove`);
  }
  for (const child of Array.from(document.body.children)) {
    if (child === root || child.tagName === "SCRIPT") continue;
    if (child.querySelector("[data-testid]")) root.append(child);
  }
}

function RowTagger() {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      tagRows(root);
      tagMenu(root);
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function ProviderAccountsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <RowTagger />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 24, padding: 16 }}>
          {providerAccountsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <ProviderAccounts
                connections={state.connections}
                activeId={state.activeId}
                unusedIds={new Set(state.unusedIds)}
                busyId={state.busyId}
                renewingId={state.renewingId}
                replacingId={state.replacingId}
                renewStates={state.renewStates}
                canSwitch={state.canSwitch}
                showActive={state.showActive}
                onActivate={noop}
                onRename={noop}
                onRemove={noop}
                onRenew={state.renew ? noop : undefined}
                onReauthenticate={state.reauthenticate ? noop : undefined}
              />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
