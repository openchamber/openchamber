export type WorktreeCreateActionsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  custom: boolean;
  props: {
    machine?: string;
  };
};

export const machineTargetItemsLocale = "de";

export const machineTargetItemsStates: readonly WorktreeCreateActionsState[] = [
  { id: "machine-target-items-base", width: 320, direction: "ltr", custom: true, props: {} },
  { id: "machine-target-items-quick-only", width: 320, direction: "ltr", custom: false, props: { machine: "" } },
  {
    id: "machine-target-items-machine-long",
    width: 320,
    direction: "ltr",
    custom: true,
    props: { machine: "Entwicklungsrechner für das verteilte OpenChamber-Projekt" },
  },
  { id: "machine-target-items-narrow", width: 132, direction: "ltr", custom: true, props: { machine: "Werkstatt" } },
  { id: "machine-target-items-rtl", width: 320, direction: "rtl", custom: true, props: { machine: "محطة العمل" } },
];
