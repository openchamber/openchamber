import { signal } from "nsh";

import { closeMachineWorkDialog, openMachineWorkDialog, useMachineWorkDialogs } from "@/components/machine-work/machineWorkDialogState";
import { machineRequestErrorText } from "@/components/sections/machines/machine-error";
import { useMachineList } from "@/hooks/useMachineList";
import { useMachines } from "@/hooks/useMachines";
import {
  matchProjectOnMachine,
  moveSessionToMachine,
  planSessionMove,
  readCarryCandidates,
  sendProjectToMachine,
} from "@/lib/locations/machine-work-api";
import { bindSatelliteProject, MachineRequestError } from "@/lib/locations/nodes-api";
import { useNodesStore } from "@/lib/locations/nodes-store";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { translateUi } from "../../lib/i18n/ui-translate";
import { select, snapshot } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { MoveSessionToMachineDialog } from "../../ui/move-session-to-machine-dialog";
import { UseProjectOnMachineDialog } from "../../ui/use-project-on-machine-dialog";

const errorText = (error: Error): string => machineRequestErrorText(translateUi, error, "machineWork.failed").text;

async function answered<T>(request: Promise<T>) {
  try {
    return { ok: true as const, value: await request };
  } catch (failure) {
    const error = failure instanceof Error ? failure : new Error(String(failure));
    return {
      ok: false as const,
      error: { code: error instanceof MachineRequestError ? error.code : undefined, message: errorText(error) },
    };
  }
}

const planMove = (...args: Parameters<typeof planSessionMove>) => answered(planSessionMove(...args));
const submitMove = (...args: Parameters<typeof moveSessionToMachine>) => answered(moveSessionToMachine(...args));

export function MachineWorkHost(props: { testID?: string }) {
  const open = select(useMachineWorkDialogs, (state) => state.open);
  const nodes = select(useNodesStore, (state) => state.nodes);
  const filesAllowed = select(useEnterprisePolicyStore, (state) => state.remoteMachineFiles);
  const preparing = signal(false);
  const machines = useHook(() => useMachines());
  const progress = useHook(() => useMachineList(preparing()));
  const projects = () => {
    const dialog = open();
    return dialog?.kind === "use-project" ? [dialog] : [];
  };
  const moves = () => {
    const dialog = open();
    return dialog?.kind === "move-session" ? [dialog] : [];
  };
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  return (
    <>
      <Each of={projects()} key={(dialog) => `${dialog.directory}:${dialog.machineId ?? ""}`}>
        {(dialog) => (
          <UseProjectOnMachineDialog
            testID={id("use-project")}
            directory={dialog().directory}
            label={dialog().label}
            machineId={dialog().machineId ?? null}
            next={dialog().next}
            onClose={closeMachineWorkDialog}
            machines={machines()}
            filesAllowed={filesAllowed()}
            matchProjectOnMachine={matchProjectOnMachine}
            readCarryCandidates={readCarryCandidates}
            sendProjectToMachine={sendProjectToMachine}
            bindSatelliteProject={bindSatelliteProject}
            satelliteProjects={(machineId) => progress().machines?.find((machine) => machine.id === machineId)?.satellite}
            satelliteError={progress().error}
            onPreparingChange={preparing.set}
            machineRequestErrorText={errorText}
            openMachineWorkDialog={openMachineWorkDialog}
          />
        )}
      </Each>
      <Each of={moves()} key={(dialog) => `${dialog.source ?? ""}:${dialog.sessionId}:${dialog.machineId}`}>
        {(dialog) => (
          <MoveSessionToMachineDialog
            testID={id("move-session")}
            sessionId={dialog().sessionId}
            title={dialog().title}
            machineId={dialog().machineId}
            source={dialog().source ?? null}
            machineName={nodes().get(dialog().machineId)?.name}
            onClose={closeMachineWorkDialog}
            planSessionMove={planMove}
            moveSessionToMachine={submitMove}
            setCurrentSession={(sessionId, key, options) => snapshot(useSessionUIStore).setCurrentSession(sessionId, key, options)}
          />
        )}
      </Each>
    </>
  );
}
