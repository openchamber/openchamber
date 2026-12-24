import { host, View } from "nsh";

import { PermissionDock } from "../../src/ui/permission-dock";
import { permissionDockStates } from "../../src/ui/permission-dock.states";
import { probe } from "../probe";

export function PermissionDockFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground" style={host.params.roomAbove ? { paddingTop: Number(host.params.roomAbove), gap: Number(host.params.roomAbove) } : undefined}>
      {permissionDockStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <PermissionDock
            testID={state.id}
            sessionId={state.sessionId}
            directory={state.directory}
            hidden={state.hidden}
            permissions={state.permissions}
            respond={(permission, response, note) => {
              probe([state.id, "respond", permission.id, response, ...(note ? [note] : [])].join(":"))();
              return host.params.failReplies ? Promise.reject(new Error("reply failed")) : Promise.resolve();
            }}
            isFromSubagent={() => false}
          />
        </View>
      ))}
    </View>
  );
}
