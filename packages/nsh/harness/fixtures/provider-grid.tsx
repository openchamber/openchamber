import { host, signal, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { ProviderGrid } from "../../src/ui/provider-grid";
import { BLOCKED, GRID_MODES, STATUSES, gridData, gridStates } from "../../src/ui/provider-grid.states";
import type { GridMode } from "../../src/ui/provider-grid.states";
import { probe } from "../probe";

function GridFrame(props: { state: typeof gridStates[number]; mode: GridMode }) {
  const { id, width } = props.state;
  const { lock, machineLock, ...data } = gridData(props.state);
  const disabled = signal(data.disabledProviders);
  const policy = () => props.mode.startsWith("policy") || props.mode === "enterprise";
  const classification = () => {
    if (props.mode === "classifier-ready") return "ready";
    if (props.mode === "classifier-off") return "off";
    return props.mode === "classifier-not-set-up" ? "not-set-up" : null;
  };
  return (
    <View testID={`${id}-frame`} style={{ width, height: 465, direction: "direction" in props.state ? props.state.direction : "ltr" }}>
      <ProviderGrid
        {...data}
        testID={id}
        runtimeKey="fixture"
        reloadRevision={0}
        disabledProviders={disabled()}
        enterprise={{ locked: policy(), organization: policy() ? "Example Org" : null, policyUnreadable: props.mode === "policy-unreadable" }}
        details={{
          directory: data.directory, runtimeKey: "fixture", blocked: props.mode === "enterprise" ? BLOCKED : [],
          statuses: STATUSES, projectProviderIds: new Set(["opencode"]), restricted: props.mode === "enterprise" ? true : props.mode === "policy-missing" ? false : null,
        }}
        classificationStatus={classification()}
        machineLock={machineLock}
        toggleLockReason={lock ? t("settings.providers.enterpriseMode") : undefined}
        onSelect={(provider) => probe(`${id}:select:${provider}`)()}
        onConnect={probe(`${id}:connect`)}
        onOpenClassification={probe(`${id}:classification`)}
        openPolicyDocs={(url) => probe(`${id}:docs:${url}`)()}
        onEnableProvider={(provider) => {
          probe(`${id}:enable:${provider}`)();
          disabled.set({ ...disabled(), ids: disabled().ids.filter((id) => id !== provider) });
        }}
      />
    </View>
  );
}

export function ProviderGridFixture() {
  const mode = signal<GridMode>("normal");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View class="flex-row flex-wrap gap-2">
        {GRID_MODES.map((item) => <View role="button" testID={`provider-grid-mode-${item}`} onPress={() => mode.set(item)}><Text>{item}</Text></View>)}
      </View>
      {gridStates.filter(({ id }) => !host.params.only || host.params.only === id).map((state) => <GridFrame state={state} mode={mode()} />)}
    </View>
  );
}
