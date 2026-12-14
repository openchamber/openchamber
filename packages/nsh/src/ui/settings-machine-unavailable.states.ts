import type { SettingsMachineUnavailableProps } from "./settings-machine-unavailable";

type State = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale?: "uk";
  checkout?: boolean;
  props: Pick<SettingsMachineUnavailableProps, "area" | "machine" | "name" | "reason">;
};

export const availableCheckout = { id: "/work/current", path: "/work/current", label: "Current project" };
export function checkoutDirectory(machine: string | null) {
  return machine ? `/nodes/${machine}${availableCheckout.path}` : availableCheckout.path;
}
const base: State = {
  id: "machine-offline", width: 540, height: 300, direction: "ltr",
  props: { area: "opencode", machine: "b00000000001", name: "Build computer", reason: "offline" },
};

export const settingsMachineUnavailableStates: readonly State[] = [
  base,
  { ...base, id: "machine-outdated", props: { ...base.props, reason: "outdated" } },
  { ...base, id: "machine-forbidden", props: { ...base.props, reason: "forbidden" } },
  { ...base, id: "machine-failed", props: { ...base.props, reason: "failed" } },
  { ...base, id: "machine-usage-outdated", props: { ...base.props, area: "usage", reason: "outdated" } },
  { ...base, id: "machine-usage-forbidden", props: { ...base.props, area: "usage", reason: "forbidden" } },
  { ...base, id: "machine-usage-failed", props: { ...base.props, area: "usage", reason: "failed" } },
  { ...base, id: "machine-checkout", props: { ...base.props, reason: "checkout" }, checkout: true },
  { ...base, id: "machine-checkout-no-projects", props: { ...base.props, reason: "checkout" } },
  { ...base, id: "machine-local-checkout", props: { ...base.props, machine: null, reason: "checkout" }, checkout: true },
  { ...base, id: "machine-narrow", width: 250, height: 160, props: { ...base.props, name: "Production build computer for the documentation project" } },
  { ...base, id: "machine-rtl", direction: "rtl" },
  { ...base, id: "machine-uk", locale: "uk" },
];

export function settingsMachineUnavailableState(id: string | null) {
  return settingsMachineUnavailableStates.find((state) => state.id === id) ?? base;
}
