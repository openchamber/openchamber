import type { openMachineWorkDialog } from "@/components/machine-work/machineWorkDialogState";

import { MoveSessionToMachineDialog } from "./move-session-to-machine-dialog";
import { UseProjectOnMachineDialog } from "./use-project-on-machine-dialog";

export type MachineWorkDialogsProps = {
  open?: Parameters<typeof openMachineWorkDialog>[0] | null;
  closeMachineWorkDialog?: () => void;
  useProjectOnMachineDialogProps?: Omit<Parameters<typeof UseProjectOnMachineDialog>[0], "directory" | "label" | "machineId" | "next" | "onClose">;
  moveSessionToMachineDialogProps?: Omit<Parameters<typeof MoveSessionToMachineDialog>[0], "sessionId" | "title" | "machineId" | "source" | "onClose">;
};

export function MachineWorkDialogs(props: MachineWorkDialogsProps = {}) {
  const project = () => {
    const open = props.open;
    return open?.kind === "use-project" ? [open] : [];
  };
  const session = () => {
    const open = props.open;
    return open?.kind === "move-session" ? [open] : [];
  };
  const close = () => props.closeMachineWorkDialog?.();

  return (
    <>
      <Each of={project()} key={(open) => `${open.directory}:${open.machineId ?? ""}`}>
        {(open) => (
          <UseProjectOnMachineDialog
            {...props.useProjectOnMachineDialogProps}
            directory={open().directory}
            label={open().label}
            machineId={open().machineId ?? null}
            next={open().next}
            onClose={close}
          />
        )}
      </Each>
      <Each of={session()} key={(open) => `${open.source ?? ""}:${open.sessionId}:${open.machineId}`}>
        {(open) => (
          <MoveSessionToMachineDialog
            {...props.moveSessionToMachineDialogProps}
            sessionId={open().sessionId}
            title={open().title}
            machineId={open().machineId}
            source={open().source ?? null}
            onClose={close}
          />
        )}
      </Each>
    </>
  );
}
