import { host, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { formatCompactNumber } from "../../src/lib/numberFormat";
import { ProvidersPage, type ProviderPageDetails, type ProvidersPageProps } from "../../src/ui/providers-page";
import { providerPageCatalog, providerPageCandidate, providerPageConnectable, providerPageConnected, providerPageDirectory, providerPageModels, providerPageProvider, providersPageStateOf } from "../../src/ui/providers-page.states";
import { probe } from "../probe";

export function ProvidersPageFixture() {
  const state = providersPageStateOf(String(host.params.state ?? ""));
  const branch = state.branch;
  const rtl = state.direction === "rtl";
  const ready = signal(!rtl);
  if (rtl) void showLocale("ar").then(() => ready.set(true));

  const hidden = signal<readonly { providerID: string; modelID: string }[]>([]);
  const failed = branch === "picker-failed";
  const loading = branch === "picker-loading" || branch === "loading-auth";
  const noModels = branch === "empty-models";
  const signedOut = branch === "missing-auth";
  const body = providerPageCatalog.integrations[0];
  const credentials = body?.connections.flatMap((connection) => connection.type === "credential" && !signedOut ? [connection] : []) ?? [];
  const details: ProviderPageDetails = {
    showModels: !signedOut,
    canHideModels: !noModels,
    modelDetails: new Map(providerPageModels.map((model) => [model.id, {
      context: formatCompactNumber(model.limit.context), output: formatCompactNumber(model.limit.output), tools: model.capabilities.tools, attachment: model.capabilities.input.includes("image"),
    }])),
    auth: {
      integrationId: providerPageConnected, signInIntegrationId: providerPageConnected, keyMethod: body?.methods.find((method) => method.type === "key"),
      showApiKey: true, signInMethods: [], credentials,
    },
    accountSwitching: credentials.length ? { count: credentials.length, borrows: false } : undefined,
  };
  const detailBranches = ["detail", "empty-models", "missing-auth", "loading-auth"];
  const request: ProvidersPageProps["request"] = detailBranches.includes(branch) ? { kind: "provider", id: providerPageConnected }
    : branch === "classification" ? { kind: "classification" }
    : branch === "candidate" ? { kind: "connect", id: providerPageCandidate }
    : branch === "custom" ? { kind: "connect", id: "__custom_provider__" }
    : branch.startsWith("picker") ? { kind: "connect", id: "" } : undefined;

  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
      <View testID={state.id} style={{ width: state.width, height: state.height, direction: state.direction }}>
        {ready() ? (
          <ProvidersPage
            testID={state.id}
            request={request}
            directory={providerPageDirectory}
            runtimeKey="fixture"
            providers={branch === "empty-grid" ? [] : [{ ...providerPageProvider, models: noModels ? [] : providerPageModels }]}
            catalog={loading || failed ? null : providerPageCatalog}
            integrationsLoadFailed={failed}
            catalogProviders={providerPageConnectable}
            connectableProviders={loading || failed ? null : providerPageConnectable}
            gridDetails={{
              directory: providerPageDirectory, runtimeKey: "fixture", blocked: [], projectProviderIds: new Set(), restricted: false,
              statuses: new Map([[providerPageConnected, noModels ? { kind: "noModels" } : signedOut ? { kind: "signInNeeded" } : { kind: "connected" }]]),
            }}
            enterprise={{ locked: branch === "locked" }}
            disabledProviders={{ status: "ready", ids: [] }}
            details={new Map([[providerPageConnected, details]])}
            visibility={{
              saving: false,
              saveFailed: false,
              hiddenModels: hidden(),
              set: (providerId: string, modelIds: string[], mode: "show" | "hide" | "replace") => {
                probe(`${state.id}:visibility:${providerId}:${mode}:${modelIds.join(",")}`)();
                const next = hidden().filter(({ providerID, modelID }) => providerID !== providerId || (mode !== "replace" && !modelIds.includes(modelID)));
                if (mode !== "show") next.push(...modelIds.map((modelID) => ({ providerID: providerId, modelID })));
                hidden.set(next);
              },
            }}
          />
        ) : null}
      </View>
    </View>
  );
}
