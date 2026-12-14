import { builtinAgentLabel } from '@/lib/agentLabel';
import type { I18nKey } from '@/lib/i18n';
import type { Session } from '@/lib/opencode/model';
import { isSubagentSession } from '@/lib/sessionWorkLineage';

const BUILTIN_AGENT_IDS = new Set(['build', 'plan', 'general', 'explore']);

export type AgentLabelLocalization = {
  locale: string;
  t: (key: I18nKey) => string;
};

export const formatSubagentAgent = (
  agent: string | undefined,
  localize?: AgentLabelLocalization,
): string | undefined => {
  const trimmed = agent?.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  const normalized = BUILTIN_AGENT_IDS.has(lower) ? lower : trimmed;
  if (localize && localize.locale !== 'en') {
    return builtinAgentLabel(normalized, localize.t) ?? normalized;
  }
  return normalized;
};

export const subagentTaskLabel = (
  agent: string | undefined,
  task: string | undefined,
  localize?: AgentLabelLocalization,
): string => {
  const name = formatSubagentAgent(agent, localize);
  const description = task?.trim();
  if (!name) return description || '';
  if (!description || name.toLowerCase() === description.toLowerCase()) return name;
  if (description.startsWith(`${name} · `)) return description;
  return `${name} · ${description}`;
};

export const subagentRowDetail = (
  detail: string | undefined,
  agent: string | undefined,
  rawAgent: string | undefined,
): string | undefined => {
  const trimmed = detail?.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (agent && lower === agent.toLowerCase()) return undefined;
  if (rawAgent && lower === rawAgent.trim().toLowerCase()) return undefined;
  return detail;
};

export const sessionDisplayTitle = (
  session: Session | undefined,
  localize?: AgentLabelLocalization,
): string => (
  session && isSubagentSession(session)
    ? subagentTaskLabel(session.agent, session.title, localize)
    : session?.title?.trim() || ''
);
