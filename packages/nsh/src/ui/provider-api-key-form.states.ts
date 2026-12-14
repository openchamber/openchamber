import type { IntegrationKeyMethod } from "@/lib/opencode/model";

export type ProviderApiKeyFormFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  keyMethod: IntegrationKeyMethod | undefined;
};

export const cloudflareGatewayKey: IntegrationKeyMethod = {
  type: "key",
  label: "Gateway API token",
  form: [
    { key: "accountId", title: "Enter your Cloudflare Account ID", required: true, type: "string", placeholder: "e.g. 1234567890abcdef1234567890abcdef" },
    { key: "gatewayId", title: "Enter your Cloudflare AI Gateway ID", required: true, type: "string", placeholder: "e.g. my-gateway" },
  ],
};

export const providerApiKeyFormStates: readonly ProviderApiKeyFormFixtureState[] = [
  { id: "provider-api-key-form-bare", width: 640, direction: "ltr", keyMethod: { type: "key", label: "API key" } },
  { id: "provider-api-key-form-fields", width: 640, direction: "ltr", keyMethod: cloudflareGatewayKey },
  { id: "provider-api-key-form-no-method", width: 640, direction: "ltr", keyMethod: undefined },
  { id: "provider-api-key-form-narrow", width: 320, direction: "ltr", keyMethod: cloudflareGatewayKey },
  { id: "provider-api-key-form-rtl", width: 640, direction: "rtl", keyMethod: cloudflareGatewayKey },
];
