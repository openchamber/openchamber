import { host, platform, signal, View } from "nsh";

import "../../src/host/buffer";
import { locale, showLocale, t } from "../../src/lib/i18n";
import { RemoteConnectionForm, type RemoteConnectionFormProps } from "../../src/ui/remote-connection-form";
import {
  bridgeError, connectionFormStatesFor, fixtureImportValue, latencyMs, probeError, prefix, sampleUrl, savedHosts,
  type RemoteConnectionFormState,
} from "../../src/ui/remote-connection-form.states";
import { probe } from "../probe";

const pending = () => new Promise<never>(() => undefined);

function FormCase({ state }: { state: RemoteConnectionFormState }) {
  const { id, width, height, direction, outcome, importState } = state;
  const mark = (step: string) => probe(`${id}:${step}`)();
  const probeStatus = outcome === "saving" || outcome === "save-error" ? "ok" : outcome;
  const probeResult = probeStatus && probeStatus !== "testing" && probeStatus !== "failed"
    ? { status: probeStatus, latencyMs }
    : undefined;
  const link = fixtureImportValue(importState);
  const initialFeedback = (): RemoteConnectionFormProps["initialFeedback"] => ({
    probe: probeResult,
    testing: outcome === "testing" || outcome === "saving" || importState === "testing",
    error: outcome === "failed" ? probeError
      : outcome === "save-error" ? bridgeError
      : importState === "failed" ? t("onboarding.remoteConnection.errors.failedToSaveConnection")
      : importState === "invalid" ? t("settings.remoteInstances.direct.error.invalidConnectLink")
      : undefined,
  });
  return (
    <View testID={`${id}-frame`} style={{ width, height, direction }}>
      <RemoteConnectionForm
        {...state.props}
        testID={id}
        initialView={importState ? "import" : undefined}
        initialConnectLink={link}
        initialFeedback={initialFeedback()}
        onBack={probe(`${id}:back`)}
        onSwitchToLocal={state.switchToLocal ? probe(`${id}:local`) : undefined}
        onConnect={probe(`${id}:connect`)}
        resolveDesktopHostUrl={(value) => {
          const address = value.trim();
          if (address === `${sampleUrl}/connect?t=sample`) {
            return { persistedUrl: sampleUrl, redeemUrl: address };
          }
          return address === sampleUrl || address === "https://wrong-service.example.test/openchamber"
            || address === state.props.initialUrl && address.startsWith("https://")
            ? { persistedUrl: address, redeemUrl: null } : null;
        }}
        desktopHostProbe={async (target) => {
          mark("probe");
          mark(`probe:${target}`);
          if (outcome === "testing") return pending();
          if (outcome === "failed") throw new Error(probeError);
          return probeResult ?? { status: "ok", latencyMs };
        }}
        desktopHostsGet={async () => {
          if (state.hosts === "failed") throw new Error(bridgeError);
          if (state.hosts === "loading") return pending();
          return { hosts: state.hosts === "empty" ? [] : savedHosts };
        }}
        desktopHostsSet={state.missingSave ? undefined : async (selection) => {
          mark("save");
          if (outcome === "saving") return pending();
          if (outcome === "save-error") throw new Error(bridgeError);
          const selected = selection.hosts.find(({ id: hostId }) => hostId === selection.defaultHostId);
          if (selected && selection.initialHostChoiceCompleted) mark(`selected:${selected.id}:${selected.label}`);
        }}
        isDesktopShell={() => true}
        restartDesktopApp={async () => mark("restart")}
        navigateToRedeemUrl={(target) => { if (target === `${sampleUrl}/connect?t=sample`) mark("redeem"); }}
        importDesktopHostPairing={async () => {
          mark("import");
          if (importState === "testing") return pending();
          if (importState === "failed") throw new Error();
          return { hosts: [savedHosts[0]], hostId: savedHosts[0].id };
        }}
      />
    </View>
  );
}

export function RemoteConnectionFormFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const unit = String(host.params.unit ?? prefix);
  const selected = host.params.case ?? (unit === prefix ? undefined : unit);
  const states = connectionFormStatesFor(String(selected ?? ""));
  const language = host.params.locale === "en" ? "en" : "ar";
  const ready = signal(locale() === language);
  if (!ready()) void showLocale(language).then(() => ready.set(true));
  return (
    <View testID="fixture" class="self-start flex-row flex-wrap items-start gap-3 bg-background p-4 text-foreground"
      style={{ width: selected ? (states[0]?.width ?? 512) + 32 : 1068, direction: "ltr" }}>
      {ready() ? states.map((state) => <FormCase state={state} />) : null}
    </View>
  );
}
