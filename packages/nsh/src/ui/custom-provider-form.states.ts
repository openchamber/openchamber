import { createEmptyCustomProviderForm, createHeaderRow, createModelRow } from "@/components/sections/providers/custom-provider-form";
import type { CustomProviderFormState } from "@/components/sections/providers/custom-provider-form";

import type { CatalogProviders, CustomProviderIconOption } from "./custom-provider-form";

export const CUSTOM_PROVIDER_FORM_ID = "custom-provider-form";

export const customProviderIconOptions: CustomProviderIconOption[] = [
  { id: "server", icon: "server" },
  { id: "cloud", icon: "cloud" },
  { id: "database", icon: "database-2" },
  { id: "terminal", icon: "terminal-box" },
  { id: "code", icon: "code-box" },
  { id: "ai", icon: "brain-ai-3" },
];

export const customProviderCatalog: CatalogProviders = [
  { id: "openai", name: "OpenAI" },
  { id: "anthropic", name: "Anthropic" },
  { id: "openrouter", name: "OpenRouter" },
];

export const customProviderExistingIds = ["openai", "anthropic", "acme-gateway"];

const editValues = (): CustomProviderFormState => ({
  ...createEmptyCustomProviderForm(),
  providerID: "acme-gateway",
  name: "Acme gateway",
  icon: "cloud",
  protocol: "openai-responses",
  baseURL: "https://gateway.acme.example/v1",
  models: [
    { ...createModelRow(), id: "acme-large", name: "Acme Large", contextWindow: "128000", inputCapabilities: ["text", "image"] },
    { ...createModelRow(), id: "acme-small", name: "Acme Small" },
  ],
  headers: [{ ...createHeaderRow(), key: "X-Team", value: "platform" }],
  tls: { cert: "/etc/ssl/acme/client.pem", key: "/etc/ssl/acme/client.key", passphrase: "" },
  canonical: "openai",
});

export type CustomProviderFormFixtureState = {
  id: string;
  direction: "ltr" | "rtl";
  mode: "create" | "edit";
  catalog: CatalogProviders;
  initialValues?: () => CustomProviderFormState;
  allowExistingAuth?: boolean;
  authFailureHint?: string;
  withCancel?: boolean;
  withDisconnect?: boolean;
  busy?: boolean;
  directory?: string;
  discovery?: "ok" | "error";
  openCodeVersion?: string;
};

export const customProviderDiscoveredModels = [
  { id: "acme-large", name: "Acme Large" },
  { id: "vision-pro", name: "Vision Pro", limit: { context: 200000 } },
  { id: "tiny", name: "Tiny" },
];

export const customProviderFormStates: readonly CustomProviderFormFixtureState[] = [
  { id: "custom-provider-form-create", direction: "ltr", mode: "create", catalog: customProviderCatalog, withCancel: true },
  { id: "custom-provider-form-create-loading", direction: "ltr", mode: "create", catalog: "loading" },
  { id: "custom-provider-form-catalog-failed", direction: "ltr", mode: "create", catalog: "failed", withCancel: true },
  {
    id: "custom-provider-form-edit",
    direction: "ltr",
    mode: "edit",
    catalog: customProviderCatalog,
    initialValues: editValues,
    allowExistingAuth: true,
    authFailureHint: "The saved key was rejected by the gateway. Enter a new key to reconnect.",
    withCancel: true,
    withDisconnect: true,
  },
  {
    id: "custom-provider-form-edit-busy", direction: "ltr", mode: "edit", catalog: customProviderCatalog,
    initialValues: editValues, allowExistingAuth: true, withCancel: true, withDisconnect: true, busy: true,
  },
  {
    id: "custom-provider-form-edit-catalog-failed", direction: "ltr", mode: "edit", catalog: "failed", allowExistingAuth: true,
    initialValues: () => ({ ...editValues(), canonical: "command-code" }),
  },
  {
    id: "custom-provider-form-edit-inherited", direction: "ltr", mode: "edit", catalog: customProviderCatalog, allowExistingAuth: true,
    initialValues: () => ({ ...editValues(), canonical: "", inheritedCanonical: { provider: "openrouter", path: "/home/me/.config/opencode/opencode.json" } }),
  },
  {
    id: "custom-provider-form-edit-unread-canonical", direction: "ltr", mode: "edit", catalog: customProviderCatalog, allowExistingAuth: true,
    initialValues: () => ({ ...editValues(), providerID: "openai", canonical: null }),
  },
  {
    id: "custom-provider-form-edit-invalid-tls", direction: "ltr", mode: "edit", catalog: customProviderCatalog, allowExistingAuth: true,
    initialValues: () => ({ ...editValues(), tls: { cert: "/etc/ssl/acme/client.pem", key: "", passphrase: "" } }),
  },
  {
    id: "custom-provider-form-edit-discovery", direction: "ltr", mode: "edit", catalog: customProviderCatalog, allowExistingAuth: true,
    initialValues: editValues, discovery: "ok",
  },
  {
    id: "custom-provider-form-create-remote", direction: "ltr", mode: "create", catalog: customProviderCatalog,
    directory: "/nodes/0123456789ab/workspace",
  },
  { id: "custom-provider-form-create-model-list", direction: "ltr", mode: "create", catalog: customProviderCatalog, openCodeVersion: "2.6.0" },
  { id: "custom-provider-form-create-old-opencode", direction: "ltr", mode: "create", catalog: customProviderCatalog, openCodeVersion: "2.5.9" },
  {
    id: "custom-provider-form-edit-automatic", direction: "ltr", mode: "edit", catalog: customProviderCatalog, allowExistingAuth: true, openCodeVersion: "2.6.0",
    initialValues: () => ({ ...editValues(), discovery: { format: "litellm", path: "/v1/list" }, models: [] }),
  },
  {
    id: "custom-provider-form-edit-automatic-busy", direction: "ltr", mode: "edit", catalog: customProviderCatalog, allowExistingAuth: true, openCodeVersion: "2.6.0", busy: true,
    initialValues: () => ({ ...editValues(), discovery: { format: "openrouter" }, models: [] }),
  },
  {
    id: "custom-provider-form-edit-automatic-old-opencode", direction: "ltr", mode: "edit", catalog: customProviderCatalog, allowExistingAuth: true, openCodeVersion: "2.5.9",
    initialValues: () => ({ ...editValues(), discovery: { format: "openrouter" }, models: [] }),
  },
  { id: "custom-provider-form-rtl", direction: "rtl", mode: "create", catalog: customProviderCatalog, withCancel: true },
];

export const customProviderFormState = (name: string | null | undefined): CustomProviderFormFixtureState =>
  customProviderFormStates.find((state) => state.id === name) ?? customProviderFormStates[0];
