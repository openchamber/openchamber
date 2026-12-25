import {
  modelDiscoveryErrorSchema,
  modelDiscoveryResponseSchema,
  storedClientCertificateOf,
  type CustomProviderFormState,
  type DiscoveredModel,
} from "@/components/sections/providers/custom-provider-form";
import type { CustomProviderIcon } from "@/lib/customProviderIcons";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { runtimeFetch } from "@/lib/runtime-fetch";

import { t, type I18nKey } from "../lib/i18n";
import type { IconName } from "./icons";

export const hasClientCertificate = (form: CustomProviderFormState | undefined): boolean =>
  Boolean(form?.tls && (form.tls.cert.trim() || form.tls.key.trim() || form.tls.passphrase.trim()));
export type ModelDiscoveryRequest = {
  providerID?: string;
  baseURL: string;
  apiKey: string;
  headers: Record<string, string>;
  tls: ReturnType<typeof storedClientCertificateOf>;
  enrich: true;
  metadataProviderID: string;
};
export type ModelCapabilityList = Extract<keyof CustomProviderFormState["models"][number], "inputCapabilities" | "outputCapabilities">;
export const ERROR_CLASS = "mt-1 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error";
export async function fetchProviderModels(request: ModelDiscoveryRequest, directory: string | null | undefined): Promise<DiscoveredModel[]> {
  const response = await runtimeFetch(nodeIdOfLocation(directory) ? "/api/provider/discover-models/machine" : "/api/provider/discover-models", {
    query: directory ? { directory } : { machineOnly: "1" },
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  const payload = await response.json().catch(() => null);
  const parsed = modelDiscoveryResponseSchema.safeParse(payload);
  if (!response.ok || !parsed.success) {
    throw new Error(modelDiscoveryErrorSchema.safeParse(payload).data?.error || t("settings.providers.page.custom.discovery.failed"));
  }
  return parsed.data.models;
}

export type CustomProviderIconOption = { id: CustomProviderIcon; icon: IconName };
export const ICON_OPTION_KEY = {
  server: "settings.providers.page.custom.field.icon.option.server",
  cloud: "settings.providers.page.custom.field.icon.option.cloud",
  database: "settings.providers.page.custom.field.icon.option.database",
  terminal: "settings.providers.page.custom.field.icon.option.terminal",
  code: "settings.providers.page.custom.field.icon.option.code",
  ai: "settings.providers.page.custom.field.icon.option.ai",
} as const satisfies Record<CustomProviderIcon, I18nKey>;

// React's CUSTOM_PROVIDER_ICONS (packages/ui/src/lib/customProviderIcons.ts), in its order: the form offers them
// unless the host passes its own list.
export const CUSTOM_PROVIDER_ICONS: readonly CustomProviderIconOption[] = [
  { id: "server", icon: "server" },
  { id: "cloud", icon: "cloud" },
  { id: "database", icon: "database-2" },
  { id: "terminal", icon: "terminal-box" },
  { id: "code", icon: "code-box" },
  { id: "ai", icon: "brain-ai-3" },
];

export const PROTOCOLS = ["openai-chat", "openai-responses", "anthropic-messages"] as const;
export const MONO_INPUT = "font-mono text-xs";
