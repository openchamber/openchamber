import { host, View } from "nsh";

import type { Machine } from "@/lib/locations/nodes-api";

import { AddMachineDialog } from "../../src/ui/add-machine-dialog";
import { ADD_MACHINE_FRAME, ADD_MACHINE_ID } from "../../src/ui/add-machine-dialog.states";
import { Dialog, DialogContent } from "../../src/ui/dialog/dialog";
import { probe } from "../probe";

export function AddMachineDialogFixture() {
  const fails = host.params.fail === "true";
  const dialog = () => (
    <AddMachineDialog
      testID={ADD_MACHINE_ID}
      onClose={probe(`${ADD_MACHINE_ID}:close`)}
      onAdded={(machine, updated, installed) => probe(`${ADD_MACHINE_ID}:added:${machine.id}:${updated}:${installed}`)()}
      addMachine={async (request) => {
        probe(`${ADD_MACHINE_ID}:add:${JSON.stringify(request)}`)();
        if (fails) throw new Error("connection refused");
        const node: Machine = {
          id: "node-1",
          linked: true,
          removal: null,
          name: "build box",
          serverId: "server-1",
          source: "pairing",
          routes: [],
          auto: false,
          addedAt: "2026-03-10T12:00:00Z",
          lastSeenAt: null,
          last: null,
          reach: "online",
          route: null,
          error: null,
          errorCode: null,
          slots: null,
          projects: null,
          satellite: [],
          checkedAt: null,
        };
        return { node, updated: false };
      }}
      errorText={(error) => ({ text: "The machine did not answer", diagnostic: error.message })}
    />
  );
  return (
    <View testID="fixture" class="relative bg-background" style={ADD_MACHINE_FRAME}>
      {host.params.nested === "true" ? <Dialog open><DialogContent>{dialog()}</DialogContent></Dialog> : dialog()}
    </View>
  );
}
