import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { claimSideSession } from "../../src/app/btw/side-session";
import { BtwPanel, type BtwPanelState } from "../../src/ui/btw-panel";
import { Button } from "../../src/ui/button";

const running: BtwPanelState = {
  parentPromoted: false, btwSessionId: "ses_fork", btwDirectory: "/work/app", boundaryMessageID: "msg_a",
  collapsed: false, creating: true, pending: true,
};
const panel = signal(running);
const change = (patch: Partial<BtwPanelState>) => () => panel.update((current) => ({ ...current, ...patch }));

function Body(props: { sessionId: string }) {
  const holds = claimSideSession(false, props.sessionId);
  return <Text>{holds() ? "body holds" : "body waits"}</Text>;
}

mount(() => (
  <View class="flex-1 justify-end bg-background pt-[600px]">
    <View class="relative h-12 w-full">
      <BtwPanel testID="btw" parentSessionId="ses_parent" panel={panel()} hidden={panel().btwSessionId === "never"} onExit={() => undefined}
        renderLiveBody={(ref) => <Body sessionId={ref.btwSessionId} />} />
    </View>
    <Button testID="created" label="Created" onPress={change({ creating: false })} />
    <Button testID="sent" label="Sent" onPress={change({ pending: false })} />
    <Button testID="boundary" label="Boundary" onPress={change({ boundaryMessageID: "msg_b" })} />
    <Button testID="gone" label="Gone" onPress={change({ btwSessionId: null, creating: false, pending: false })} />
    <Text>{`creating=${panel().creating} pending=${panel().pending} boundary=${panel().boundaryMessageID}`}</Text>
  </View>
));
