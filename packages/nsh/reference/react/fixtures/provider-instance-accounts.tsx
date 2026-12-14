import { ProviderInstanceAccounts } from "@/components/sections/openchamber/ProviderInstanceAccounts";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";

import {
  fakeProviderAccountsApi,
  providerInstanceAccountsStates,
  providerInstanceIdentities,
} from "../../../src/ui/provider-instance-accounts.states";
import { Tagger } from "./tag";

const api = fakeProviderAccountsApi();

let prepared = false;

function makeTag(t: (key: string) => string) {
  return (root: HTMLElement) => {
    for (const { id } of providerInstanceAccountsStates) {
      const unit = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
      if (!unit) continue;
      unit.setAttribute("data-testid", id);
      const header = unit.children[0];
      header?.querySelector(".truncate")?.setAttribute("data-testid", `${id}-instance`);
      header?.querySelector(".mt-0\\.5")?.setAttribute("data-testid", `${id}-status`);
      for (const button of unit.querySelectorAll("button")) {
        const label = button.textContent ?? "";
        if (label === t("sessionAuth.error.retry")) button.setAttribute("data-testid", `${id}-retry`);
        if (label === t("settings.github.page.actions.addAccount")) button.setAttribute("data-testid", `${id}-add-account`);
      }
    }
  };
}

function Frames() {
  const { t } = useI18n();
  if (!prepared) {
    prepared = true;
    useSourceControlAuthStore.setState({ identities: providerInstanceIdentities, identitiesLoaded: true, identitiesError: null });
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <Tagger apply={makeTag(t)} />
      {providerInstanceAccountsStates.map(({ id, width, direction, descriptor, identity }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
          <ProviderInstanceAccounts descriptor={descriptor} identity={identity} sourceControl={api} />
        </div>
      ))}
    </div>
  );
}

export function ProviderInstanceAccountsFixture() {
  return (
    <I18nProvider>
      <Frames />
    </I18nProvider>
  );
}
