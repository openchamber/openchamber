import { host, signal, View } from "nsh";

import type { ProviderWithModelList } from "@/stores/config/types";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { ModelSelector } from "../../src/ui/model-selector";
import type { ModelSelectorReadiness } from "../../src/ui/model-selector";
import { modelSelectorProviders, modelSelectorStatesOf } from "../../src/ui/model-selector.states";
import type { ModelSelectorFixtureKind, ModelSelectorState } from "../../src/ui/model-selector.states";
import { probe } from "../probe";
import { fixtureCatalog } from "../model-catalog";

const READINESS = {
  ready: { isReady: true, isUnavailable: false },
  loading: undefined,
  unavailable: { isReady: false, isUnavailable: true },
  mobile: { isReady: true, isUnavailable: false },
} satisfies Record<ModelSelectorFixtureKind, ModelSelectorReadiness | undefined>;

function seedStores(kind: ModelSelectorFixtureKind) {
  const loaded = kind === "ready" || kind === "mobile";
  const catalog: ProviderWithModelList[] = JSON.parse(JSON.stringify(fixtureCatalog(modelSelectorProviders).map((provider) => ({ ...provider, env: [], options: {}, source: "config" }))));
  const providers: ProviderWithModelList[] = loaded ? catalog : [];
  useConfigStore.setState({ providers, providersLoaded: loaded, lastDisconnectReason: kind === "unavailable" ? "init_error" : null });
  const [providerID, modelID] = String(host.params.hiddenModel ?? "").split("/");
  useUIStore.setState({ isMobile: kind === "mobile", hiddenModels: providerID && modelID ? [{ providerID, modelID }] : [] });
}

function StateFrame(props: { state: ModelSelectorState; kind: ModelSelectorFixtureKind }) {
  const { id, width, direction, withVariantChange } = props.state;
  const selection = signal({ providerId: props.state.props.providerId, modelId: props.state.props.modelId });
  const variant = signal<string | null | undefined>(props.state.props.variant);
  return (
    <View testID={`${id}-frame`} class="flex-row" style={{ width, direction }}>
      <ModelSelector
        testID={id}
        {...props.state.props}
        providerId={selection().providerId}
        modelId={selection().modelId}
        variant={variant()}
        readiness={READINESS[props.kind]}
        autoReady={props.state.props.offerAuto}
        onChange={(providerId, modelId) => {
          probe(`change:${id}:${providerId}/${modelId}`)();
          selection.set({ providerId, modelId });
        }}
        onVariantChange={withVariantChange ? (next) => {
          probe(`variant:${id}:${next ?? "default"}`)();
          variant.set(next);
        } : undefined}
      />
    </View>
  );
}

function Fixture(props: { kind: ModelSelectorFixtureKind }) {
  seedStores(props.kind);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {modelSelectorStatesOf[props.kind].map((state) => (
        <StateFrame state={state} kind={props.kind} />
      ))}
    </View>
  );
}

export const ModelSelectorFixture = () => <Fixture kind="ready" />;
export const ModelSelectorLoadingFixture = () => <Fixture kind="loading" />;
export const ModelSelectorUnavailableFixture = () => <Fixture kind="unavailable" />;
export const ModelSelectorMobileFixture = () => <Fixture kind="mobile" />;
