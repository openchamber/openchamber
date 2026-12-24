import { host, View } from "nsh";

import "../../src/host/buffer";
import { ConnectComputerDialog } from "../../src/ui/connect-computer-dialog";
import { CONNECT_COMPUTER_ID, CONNECT_QR_PLACEHOLDER, connectComputerState, connectPairingResult } from "../../src/ui/connect-computer-dialog.states";
import { probe } from "../probe";

export function ConnectComputerDialogFixture() {
  const state = connectComputerState(String(host.params.state ?? ""));
  const fail = host.params.create === "fail";
  return (
    <View testID="fixture" class="flex-1 w-full bg-background" style={{ direction: state.direction }}>
      <ConnectComputerDialog
        testID={CONNECT_COMPUTER_ID}
        clientAuth={{
          createPairingSession: async (input) => {
            probe(`create:${(input?.allowedClientKinds ?? []).join(",")}:${input?.label ?? ""}:${input?.serverUrl ?? ""}:${String(input?.includeRelay)}`)();
            if (fail) throw new Error("The server refused the pairing");
            return connectPairingResult;
          },
        }}
        options={state.options}
        startWithPhone={state.startWithPhone}
        remoteMachines={state.remoteMachines}
        fallbackOrigin="http://127.0.0.1:3000"
        qrDataUrl={async () => CONNECT_QR_PLACEHOLDER}
        onCreated={(id) => probe(`created:${id}`)()}
        onClose={probe("close")}
      />
    </View>
  );
}
