import type { ProviderAuthMethodsLoadingProps } from "./provider-auth-methods-loading";

type ProviderAuthMethodsLoadingState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<ProviderAuthMethodsLoadingProps, "integrationId" | "canAdd">;
};

export const providerAuthMethodsLoadingLocale = "fr";

export const providerAuthMethodsLoadingStates: readonly ProviderAuthMethodsLoadingState[] = [
  { id: "provider-auth-methods-loading-can-add", width: 440, direction: "ltr", props: { integrationId: "opencode-go", canAdd: true } },
  { id: "provider-auth-methods-loading-locked", width: 440, direction: "ltr", props: { integrationId: "opencode-go", canAdd: false } },
  { id: "provider-auth-methods-loading-narrow", width: 224, direction: "ltr", props: { integrationId: "opencode-go", canAdd: true } },
  { id: "provider-auth-methods-loading-rtl", width: 440, direction: "rtl", props: { integrationId: "opencode-go", canAdd: true } },
];
