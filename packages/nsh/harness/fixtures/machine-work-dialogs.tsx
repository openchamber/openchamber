import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { MachineWorkDialogs } from "../../src/ui/machine-work-dialogs";
import { machineWorkDialogIds as ids, machineWorkDialogsFrameId, machineWorkDialogsState, machineWorkDialogsStates, moveRequest, projectRequest } from "../../src/ui/machine-work-dialogs.states";
import { probe } from "../probe";

export function MachineWorkDialogsFixture() {
  const state = machineWorkDialogsState(String(host.params.state ?? host.params.unit ?? ""));
  const open = signal(state.props.open);
  const ready = signal(state.locale === "en");
  if (state.locale !== "en") {
    void showLocale(state.locale).then((loaded) => ready.set(loaded));
  }
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="flex-1 self-stretch bg-background text-foreground" style={{ direction: state.direction }}>
      {ready() ? (
        <>
          <View
            testID={machineWorkDialogsFrameId(state, Boolean(open()))}
            accessibilityElementsHidden={Boolean(open())}
            class="flex-1 w-full items-start gap-2 bg-background p-4"
            style={{ maxWidth: state.width }}
          >
            {state.launchers ? (
              <>
                <Button testID={ids.project} variant="outline" label={t("machineWork.send.title", { project: projectRequest.label })} onPress={() => {
                  probe("open:use-project")();
                  open.set(projectRequest);
                }} />
                <Button testID={ids.move} variant="outline" label={t("machineWork.move.title")} onPress={() => {
                  probe("open:move-session")();
                  open.set(moveRequest);
                }} />
              </>
            ) : null}
          </View>
          <MachineWorkDialogs open={open()} moveSessionToMachineDialogProps={{ testID: "move-session" }} closeMachineWorkDialog={() => {
            probe("close")();
            open.set(null);
          }} />
        </>
      ) : null}
    </View>
  );
}

export const machineWorkDialogsFixtures = machineWorkDialogsStates.map(({ id }) => [id, MachineWorkDialogsFixture] as const);
