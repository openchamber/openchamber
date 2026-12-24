import { host, Scroll, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { createRuntimeUrlResolver, setRuntimeUrlResolver } from "@/lib/runtime-url";

import { CustomProviderForm } from "../../src/ui/custom-provider-form";
import {
  CUSTOM_PROVIDER_FORM_ID,
  customProviderDiscoveredModels,
  customProviderExistingIds,
  customProviderFormState,
  customProviderIconOptions,
} from "../../src/ui/custom-provider-form.states";
import { probe } from "../probe";

const refuseDiscovery = () => {
  setRuntimeUrlResolver(createRuntimeUrlResolver({ apiBaseUrl: "http://opencode.invalid" }));
  const passed = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid");
    return /^\/api\/provider\/discover-models(?:\/machine)?$/.test(pathname) ? Response.json({}, { status: 503 }) : passed(input, init);
  };
};

const answerInfo = (version: string) => {
  setRuntimeUrlResolver(createRuntimeUrlResolver({ apiBaseUrl: "http://opencode.invalid" }));
  opencodeClient.reconnectToRuntimeBaseUrl();
  const passed = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid");
    if (pathname !== "/api/info") return passed(input, init);
    probe("version-read")();
    return Response.json({ version });
  };
};

export function CustomProviderFormFixture() {
  const state = customProviderFormState(String(host.params.state ?? ""));
  const discovery = host.params.discovery ?? state.discovery;
  if (state.openCodeVersion) answerInfo(state.openCodeVersion);
  if (discovery !== "ok") refuseDiscovery();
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
            probe(`list:${JSON.stringify(plan.config.discovery)}`)();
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
