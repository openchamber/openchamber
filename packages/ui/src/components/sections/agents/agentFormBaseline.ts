import type { AgentEntity } from '@/stores/useAgentsStore';

export interface AgentFormFields {
  description: string;
  mode: 'primary' | 'subagent' | 'all';
  model: string;
  variant: string;
  steps: number | undefined;
  temperature: number | undefined;
  topP: number | undefined;
  system: string;
  color: string;
}

export interface Baseline {
  form: AgentFormFields;
  entity: AgentEntity;
}

export const sameFields = (a: AgentFormFields, b: AgentFormFields): boolean =>
  a.description === b.description &&
  a.mode === b.mode &&
  a.model === b.model &&
  a.variant === b.variant &&
  a.steps === b.steps &&
  a.temperature === b.temperature &&
  a.topP === b.topP &&
  a.system === b.system &&
  a.color === b.color;
