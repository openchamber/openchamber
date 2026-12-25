import type { FormState } from "@/components/sections/agents/agentFormBaseline";
import { isHexColor } from "@/lib/colorPresets";
import { parseModelIdentifier } from "@/lib/modelIdentifier";
import { modelVariantNames } from "@/lib/modelVariants";
import { findCatalogModel, type McpServerStatus } from "@/lib/opencode/model";
import type { AgentConfig, AgentEntityEnvelope, AgentMutationResult, AgentScope, AgentWithExtras, PermissionRule } from "@/stores/useAgentsStore";

import type { AgentPermissionsEnvelope } from "./agent-permissions-editor";

export type AgentVariantProvider = {
  id: string;
  models: Array<{ id: string; modelID: string; variants: Array<{ id: string }> }>;
};

export type AgentsPageDraft = {
  name: string;
  scope: AgentScope;
  description?: string;
  model?: string | null;
  system?: string;
  steps?: number | null;
  temperature?: number | null;
  top_p?: number | null;
  mode?: "primary" | "subagent" | "all";
  permissions?: PermissionRule[];
  hidden?: boolean;
};

export type AgentsPageProps = {
  selectedAgentName?: string | null;
  selectedAgent?: AgentWithExtras | null;
  agents?: readonly { name: string }[];
  agentDraft?: AgentsPageDraft | null;
  setAgentDraft?: (draft: AgentsPageDraft | null) => void;
  setSelectedAgent?: (name: string | null) => void;
  settingsDirectory?: string | null;
  projectScopeAvailable?: boolean;
  providers?: AgentVariantProvider[];
  fetchAgentEntity?: (name: string, directory?: string | null) => Promise<AgentEntityEnvelope | null>;
  createAgent?: (config: AgentConfig, directory?: string | null) => Promise<AgentMutationResult>;
  updateAgent?: (name: string, config: Partial<AgentConfig>, directory?: string | null) => Promise<AgentMutationResult>;
  fetchAgentPermissions?: (name: string, directory?: string | null) => Promise<AgentPermissionsEnvelope | null>;
  loadMcpConfigs?: (options: { directory?: string | null }) => Promise<boolean>;
  mcpServers?: readonly { name: string }[];
  mcpStatus?: Readonly<Partial<Record<string, McpServerStatus>>>;
  configuredAgentColor?: (stored: string | null | undefined) => string | null;
  testID?: string;
};

export type Mode = FormState["mode"];
export type FormFields = Omit<FormState, "draftName" | "draftScope">;
export type StoredAt = { legacy: boolean; path: string | null; source: AgentEntityEnvelope["source"] };

const MIGRATED_COLOR_PLACEHOLDER = "#aaaaaa";

export const defaultConfiguredAgentColor = (color: string | null | undefined): string | null => {
  const value = color?.trim();
  if (!value || !isHexColor(value) || value.toLowerCase() === MIGRATED_COLOR_PLACEHOLDER) return null;
  return value;
};

export const getVariantOptionsForModel = (providers: AgentVariantProvider[], modelValue: string): string[] => {
  const parsedModel = parseModelIdentifier(modelValue);
  if (!parsedModel) return [];
  const provider = providers.find((item) => item.id === parsedModel.providerId);
  const model = findCatalogModel(provider?.models, parsedModel.modelId);
  return modelVariantNames(model);
};

export const EMPTY_AGENTS: readonly { name: string }[] = [];
export const EMPTY_PROVIDERS: AgentVariantProvider[] = [];
