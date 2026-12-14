import type { MachineProviderLogoControlProps } from "./machine-provider-logo-control";

export type MachineProviderLogoControlState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Required<Pick<MachineProviderLogoControlProps, "preview" | "exists" | "busy" | "failed">>;
};

export const machineProviderLogoControlLocale = "de";
export const machineProviderLogoSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="24" viewBox="0 0 40 24"><path fill="teal" d="M0 0h40v24H0z"/><path fill="white" d="M8 16l6-8 6 8h-4l-2-3-2 3z"/></svg>';
export const machineProviderLogoPreview = `data:image/svg+xml;base64,${btoa(machineProviderLogoSvg)}`;

const state = (
  name: string,
  props: MachineProviderLogoControlState["props"],
  width = 320,
  direction: MachineProviderLogoControlState["direction"] = "ltr",
): MachineProviderLogoControlState => ({ id: `machine-provider-logo-control-${name}`, width, direction, props });

export const machineProviderLogoControlStates = [
  state("ready", { preview: machineProviderLogoPreview, exists: true, busy: false, failed: false }),
  state("empty", { preview: null, exists: false, busy: false, failed: false }),
  state("stored-without-preview", { preview: null, exists: true, busy: false, failed: false }),
  state("busy", { preview: machineProviderLogoPreview, exists: true, busy: true, failed: false }),
  state("busy-empty", { preview: null, exists: false, busy: true, failed: false }),
  state("busy-without-preview", { preview: null, exists: true, busy: true, failed: false }),
  state("failed-narrow", { preview: machineProviderLogoPreview, exists: true, busy: false, failed: true }, 260),
  state("failed-empty", { preview: null, exists: false, busy: false, failed: true }),
  state("failed-without-preview", { preview: null, exists: true, busy: false, failed: true }),
  state("busy-failed-rtl", { preview: machineProviderLogoPreview, exists: true, busy: true, failed: true }, 320, "rtl"),
  state("busy-failed-empty", { preview: null, exists: false, busy: true, failed: true }),
  state("busy-failed-without-preview", { preview: null, exists: true, busy: true, failed: true }),
] as const;
