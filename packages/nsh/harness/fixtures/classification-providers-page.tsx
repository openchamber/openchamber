import { host, signal, Text, View } from "nsh";

import type { ClassifierSource } from "@/lib/routing/routingApi";

import { ClassificationProvidersPage } from "../../src/ui/classification-providers-page";
import type { ClassificationRouting } from "../../src/ui/classification-providers-page";
import { CLASSIFICATION_FRAME, CLASSIFICATION_STATE } from "../../src/ui/classification-providers-page.states";
import { probe } from "../probe";

export function ClassificationProvidersPageFixture() {
  const locked = host.params.locked === "true";
  const selected = signal<ClassifierSource | null>(CLASSIFICATION_STATE.classifier?.selected ?? null);
  const load = async () => probe("load")();
  const routing = (): ClassificationRouting => ({
    ...CLASSIFICATION_STATE,
    enterpriseMode: locked,
    classifier: CLASSIFICATION_STATE.classifier ? { ...CLASSIFICATION_STATE.classifier, selected: selected() } : null,
    loaded: true,
    loadError: null,
    load,
    setClassifierSource: async (source) => {
      probe(`source:${source}`)();
      selected.set(source);
    },
    setToken: async (token) => probe(`token:${token}`)(),
    clearToken: async () => probe("token:clear")(),
    setGeminiKey: async (key) => probe(`gemini:${key}`)(),
    clearGeminiKey: async () => probe("gemini:clear")(),
  });
  return (
    <View testID="fixture" class="relative bg-background" style={CLASSIFICATION_FRAME}>
      <ClassificationProvidersPage
        testID="classification"
        titleLeading={<Text>‹</Text>}
        onOpenProvider={(provider) => probe(`provider:${provider}`)()}
        routing={routing()}
        sourceName={(source) => (source === "zen-promo" ? "OpenCode Zen" : source)}
        openExternalUrl={(url) => probe(`url:${url}`)()}
      />
    </View>
  );
}
