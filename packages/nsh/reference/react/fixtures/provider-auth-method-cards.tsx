import { ProviderAuthMethodCards } from "@/components/sections/providers/ProviderAuthMethodCards";
import { I18nProvider } from "@/lib/i18n";

import { providerAuthMethodCardsStates } from "../../../src/ui/provider-auth-method-cards.states";
import { Tagger } from "./tag";

const noop = () => {};

function tag(root: HTMLElement) {
  for (const state of providerAuthMethodCardsStates) {
    const unit = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!unit) continue;
    unit.setAttribute("data-testid", state.id);
  }
}

export function ProviderAuthMethodCardsFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {providerAuthMethodCardsStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <ProviderAuthMethodCards
              integrationId="anthropic"
              showApiKey={state.showApiKey}
              keyMethod={{ type: "key", label: "API key" }}
              signInIntegrationId="anthropic"
              signInMethods={state.signInMethods}
              credentials={state.credentials}
              accounts={state.withAccounts ? {
                activeId: state.activeId,
                unusedIds: new Set(),
                busyId: null,
                canSwitch: true,
                showActive: true,
                onActivate: noop,
                onRename: noop,
                onRemove: noop,
              } : undefined}
              inUseWithoutCredential={state.inUseWithoutCredential}
              canAdd={state.canAdd}
              directory="/Users/demo/projects/openchamber"
              connectKey={async () => {}}
              onKeySaved={noop}
              onSignedIn={noop}
            />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
