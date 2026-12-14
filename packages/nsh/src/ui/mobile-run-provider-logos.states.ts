export type MobileRunProviderLogosState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    providerIDs: readonly string[];
  };
};

const providers = ["anthropic", "openai", "google", "github-copilot"] as const;
export const mobileRunProviderCustomIcons = { ollama: "server", mistral: "server", deepseek: "server" } as const;
export const mobileRunProviderLogoSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><path fill="#2563eb" d="M0 0h12v12H0z"/></svg>';
export const mobileRunProviderLogoData = `data:image/svg+xml,${encodeURIComponent(mobileRunProviderLogoSvg)}`;

export const mobileRunProviderLogosStates: readonly MobileRunProviderLogosState[] = [
  { id: "mobile-run-provider-logos-empty", width: 320, direction: "ltr", props: { providerIDs: [] } },
  { id: "mobile-run-provider-logos-one", width: 320, direction: "ltr", props: { providerIDs: ["claude"] } },
  { id: "mobile-run-provider-logos-two", width: 320, direction: "ltr", props: { providerIDs: ["ollama", "openai"] } },
  { id: "mobile-run-provider-logos-overrides", width: 320, direction: "ltr", props: { providerIDs: ["mistral", "groq", "cohere", "deepseek"] } },
  { id: "mobile-run-provider-logos-missing", width: 320, direction: "ltr", props: { providerIDs: ["anthropic", "", "google"] } },
  { id: "mobile-run-provider-logos-capped", width: 320, direction: "ltr", props: { providerIDs: [...providers, "xai"] } },
  { id: "mobile-run-provider-logos-narrow", width: 44, direction: "ltr", props: { providerIDs: providers } },
  {
    id: "mobile-run-provider-logos-rtl",
    width: 320,
    direction: "rtl",
    props: { providerIDs: ["anthropic/مزود-النماذج-الخاص-بفريق-الأبحاث-وتطوير-البرمجيات", "openai", "google"] },
  },
];
