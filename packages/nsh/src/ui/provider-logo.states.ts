export type ProviderLogoState = {
  id: string;
  providerId: string;
  tint?: boolean;
  customIcon?: "server";
  alt?: string;
  class: string;
};

export const providerLogoStates: ProviderLogoState[] = [
  { id: "logo-anthropic", providerId: "anthropic", class: "size-6" },
  { id: "logo-alias", providerId: "claude", class: "size-6" },
  { id: "logo-tint", providerId: "openai", tint: true, class: "size-6 text-primary" },
  { id: "logo-custom-icon", providerId: "my-server", customIcon: "server", class: "size-6" },
  { id: "logo-small", providerId: "google", alt: "", class: "size-4" },
];
