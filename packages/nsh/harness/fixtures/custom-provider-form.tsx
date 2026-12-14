import { host, Scroll, View } from "nsh";

import { CustomProviderForm } from "../../src/ui/custom-provider-form";
import {
  CUSTOM_PROVIDER_FORM_ID,
  customProviderDiscoveredModels,
  customProviderExistingIds,
  customProviderFormState,
  customProviderIconOptions,
} from "../../src/ui/custom-provider-form.states";
import { probe } from "../probe";

export function CustomProviderFormFixture() {
  const state = customProviderFormState(String(host.params.state ?? ""));
  const discovery = host.params.discovery ?? state.discovery;
  return (
    <Scroll testID="fixture" class="flex-1 w-full bg-background text-foreground antialiased" contentClass="p-4" style={{ direction: state.direction }}>
      <View class="w-[640px]">
        <CustomProviderForm
          testID={CUSTOM_PROVIDER_FORM_ID}
          existingProviderIDs={new Set(customProviderExistingIds)}
          catalogProviders={state.catalog}
          mode={state.mode}
          initialValues={state.initialValues?.()}
          allowExistingAuth={state.allowExistingAuth}
          authFailureHint={state.authFailureHint}
          busy={state.busy || host.params.busy === "1"}
          directory={state.directory}
          remote={Boolean(state.directory)}
          customProviderIcons={customProviderIconOptions}
          hasProviderLogo={(id) => id === "openai" || id === "anthropic"}
          discoverModels={
            discovery === "ok"
              ? async (request) => {
                  probe(`discover:${request.baseURL}`)();
                  return customProviderDiscoveredModels;
                }
              : undefined
          }
          onSubmit={(plan) => {
            probe(`submit:${plan.providerID}:${plan.name}`)();
            probe(`canonical:${String(plan.config.canonical)}`)();
            probe(`models:${Object.keys(plan.config.models).join(",")}`)();
            probe(`large-context:${String(plan.config.models["acme-large"]?.limit?.context)}`)();
          }}
          onCancel={state.withCancel ? probe("cancel") : undefined}
          onDisconnect={state.withDisconnect ? probe("disconnect") : undefined}
        />
      </View>
    </Scroll>
  );
}
