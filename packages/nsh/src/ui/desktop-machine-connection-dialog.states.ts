export type DesktopMachineConnectionDialogState = {
  id: string;
  direction: "ltr" | "rtl";
  method: "pairing" | "address" | "ssh";
  importing: boolean;
  saving: boolean;
};

export const DESKTOP_MACHINE_DIALOG_STATE_PARAM = "state";

export const desktopMachineConnectionDialogStates: readonly DesktopMachineConnectionDialogState[] = [
  { id: "desktop-machine-connection-dialog-pairing", direction: "ltr", method: "pairing", importing: false, saving: false },
  { id: "desktop-machine-connection-dialog-address", direction: "ltr", method: "address", importing: false, saving: false },
  { id: "desktop-machine-connection-dialog-ssh-saving", direction: "ltr", method: "ssh", importing: false, saving: true },
  { id: "desktop-machine-connection-dialog-importing", direction: "ltr", method: "pairing", importing: true, saving: false },
  { id: "desktop-machine-connection-dialog-ssh", direction: "ltr", method: "ssh", importing: false, saving: false },
  { id: "desktop-machine-connection-dialog-rtl", direction: "rtl", method: "address", importing: false, saving: false },
];

export const desktopMachineConnectionMethods = ["pairing", "address", "ssh"] as const;
