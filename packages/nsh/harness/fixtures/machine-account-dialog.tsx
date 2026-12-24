import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { MachineAccountDialog } from "../../src/ui/machine-account-dialog";
import {
  accountFixtureFrames,
  accountFixtureLocale,
  consentState,
  machineAccountDialogStates,
  syncingState,
} from "../../src/ui/machine-account-dialog.states";
import type { MachineAccountDialogState } from "../../src/ui/machine-account-dialog.states";
import { probe } from "../probe";

function AccountDialogCase(props: { state: MachineAccountDialogState; left: number; top: number }) {
  const { state, left, top } = props;
  const frame = { width: state.width, height: state.height, direction: state.direction, left, top };
  const job = signal(state.job);
  const requestError = signal(state.requestError);
  const closed = signal(false);
  const event = (name: string) => probe(`${state.id}:${name}`)();

  return (
    <>
      <View testID={`${state.id}-frame`} class="absolute" style={frame} />
      {closed() ? <View testID={`${state.id}-closed`} class="absolute size-px" style={{ left, top }} /> : (
        <MachineAccountDialog
          testID={state.id}
          machine={state.machine}
          autoStart={state.autoStart}
          presentation={{ layerStyle: { ...frame, position: "absolute", flexGrow: 0, flexShrink: 0 } }}
          accountJob={() => () => ({
            job: job(),
            starting: state.starting,
            requestErrorText: requestError() === "known" ? t("settings.machines.connectForSessions")
              : requestError() ? t("settings.machines.requestFailed") : null,
            start: () => {
              event("start");
              requestError.set(undefined);
              job.set(consentState.job && { ...consentState.job, nodeId: state.machine.id });
            },
            confirmMatch: () => {
              event("match");
              if (state.matchFailure) {
                requestError.set("known");
                return;
              }
              job.set(syncingState.job && { ...syncingState.job, nodeId: state.machine.id });
            },
          })}
          jobErrorText={(error) => error.code === "consent_declined" ? t("machineWork.account.error.consentDeclined")
            : error.code === "consent_timeout" ? t("machineWork.account.error.consentTimeout") : error.message}
          cancelMachineAccountJob={async (machineId) => {
            event(`cancel:${machineId}`);
            if (state.cancelFailure) throw new Error("Fixture cancellation failed");
          }}
          openExternalUrl={(url) => event(`approval:${url}`)}
          onClose={() => {
            event("close");
            closed.set(true);
          }}
        />
      )}
    </>
  );
}

export function MachineAccountDialogFixture() {
  const selected = machineAccountDialogStates.find(({ id }) => id === (host.params.case ?? host.params.unit));
  const { width, height, cells } = accountFixtureFrames(selected);
  void showLocale(accountFixtureLocale(selected));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="relative self-start bg-background text-foreground antialiased" style={{ width, height }}>
      {cells.map(({ state, left, top }) => <AccountDialogCase state={state} left={left} top={top} />)}
    </View>
  );
}
