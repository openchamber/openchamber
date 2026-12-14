import { host, View } from "nsh";

import { UseProjectOnMachineDialog } from "../../src/ui/use-project-on-machine-dialog";
import {
  USE_PROJECT_DIRECTORY,
  USE_PROJECT_FRAME,
  USE_PROJECT_LABEL,
  USE_PROJECT_MACHINES,
  USE_PROJECT_STATE_PARAM,
  projectOnMachineState,
  projectSent,
} from "../../src/ui/use-project-on-machine-dialog.states";
import { probe } from "../probe";

export function UseProjectOnMachineDialogFixture() {
  const state = projectOnMachineState(String(host.params[USE_PROJECT_STATE_PARAM] ?? ""));
  const { id, match, files, truncated } = state;
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: USE_PROJECT_FRAME.width, height: USE_PROJECT_FRAME.height, direction: state.direction }}>
      <UseProjectOnMachineDialog
        testID={id}
        directory={USE_PROJECT_DIRECTORY}
        label={USE_PROJECT_LABEL}
        machineId={state.machineId}
        onClose={probe(`${id}:onClose`)}
        machines={USE_PROJECT_MACHINES}
        filesAllowed={state.filesAllowed}
        matchProjectOnMachine={(machineId) => {
          probe(`${id}:match:${machineId}`)();
          if (match === "pending") return new Promise(() => undefined);
          if (match === "failed") return Promise.reject(new Error("unreachable"));
          return Promise.resolve(match);
        }}
        readCarryCandidates={async () => ({ files, truncated: truncated ?? false })}
        sendProjectToMachine={async (machineId, body) => {
          probe(`${id}:send:${body.target.kind}:${body.files.join(",")}`)();
          return projectSent(machineId, body.files.length);
        }}
        bindSatelliteProject={async (_machineId, input) => {
          probe(`${id}:bind:${input.files.join(",")}`)();
          return { satellite: [] };
        }}
      />
    </View>
  );
}
