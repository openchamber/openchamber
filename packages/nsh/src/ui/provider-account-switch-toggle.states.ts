import type { ProviderAccountSwitchToggleProps } from "./provider-account-switch-toggle";

export const providerAccountSwitchToggleLocale = "fr";

export type ProviderAccountSwitchToggleState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Omit<ProviderAccountSwitchToggleProps, "onEnabledChange" | "testID">;
};

export const providerAccountSwitchToggleId = (state: string) => `provider-account-switch-toggle-${state}`;

function state(
  name: string,
  props: Partial<ProviderAccountSwitchToggleState["props"]>,
  width = 600,
  direction: "ltr" | "rtl" = "ltr",
): ProviderAccountSwitchToggleState {
  const id = providerAccountSwitchToggleId(name);
  return { id, width, direction, props: { providerId: id, directory: null, accountCount: 2, borrows: false, ...props } };
}

export const providerAccountSwitchToggleStates = [
  state("off", { enabled: false }),
  state("on", { enabled: true }),
  state("borrow", { borrows: true, enabled: false }),
  state("no-accounts", { accountCount: 0, enabled: true }),
  state("loading", {}),
  state("pending-off", { enabled: false, pending: true }),
  state("pending-on", { enabled: true, pending: true }),
  state("unavailable", { enabled: null, error: true }),
  state("save-failed", { enabled: true, error: true }),
  state("narrow", { borrows: true, accountCount: 1, enabled: false }, 250),
  state("rtl", { enabled: true }, 600, "rtl"),
];
