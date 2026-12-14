import { AccountMachineRow } from "@/components/sections/machines/AccountMachineRow";
import { I18nProvider } from "@/lib/i18n";

import { accountMachineRowStates } from "../../../src/ui/account-machine-row.states";
import { Tag, Tagger } from "./tag";

const tagControls = (root: HTMLElement) => {
  for (const { id } of accountMachineRowStates) {
    const row = root.querySelector(`[data-testid="${id}"]`);
    if (!row) continue;
    row.querySelector("span.block.truncate")?.setAttribute("data-testid", `${id}-state`);
    const buttons = Array.from(row.querySelectorAll("button"));
    const menu = buttons.find((button) => button.hasAttribute("aria-haspopup"));
    menu?.setAttribute("data-testid", `${id}-actions`);
    buttons.find((button) => button !== menu && button.textContent?.trim())?.setAttribute("data-testid", `${id}-connect`);
  }
};

export function AccountMachineRowFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagControls} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {accountMachineRowStates.map(({ id, width, direction, machine, busy, connectable, window, windowDisabled, account }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <AccountMachineRow
                machine={machine}
                busy={busy}
                onConnect={connectable ? () => undefined : undefined}
                accountWindow={window ? { state: { machineId: "node-1", phase: window }, open: () => undefined, disabled: windowDisabled === true } : null}
                account={account}
              />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
