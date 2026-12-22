import type { ControlInput } from '../openchamber-control/contracts.js';
import { asNonEmptyString, isRecord, isString } from '../shared/guards.js';

interface AgentCall extends ControlInput {
  action?: unknown;
  parameters?: unknown;
  pool?: unknown;
}
type Guards = Pick<typeof import('../shared/guards.js'), 'isRecord' | 'isString'>;

export function withSquadNames(call: AgentCall, guards: Guards): AgentCall {
  const action = guards.isString(call.action) ? call.action.trim() : '';
  const renameLinks = (json: string) => json.replace(/"poolIds"(?=\s*:)/g, '"squadIds"');
  const squadFields = ({ pool, poolId, ...rest }: AgentCall): AgentCall => {
    if (pool !== undefined) rest.squad = pool;
    if (poolId !== undefined) rest.squadId = poolId;
    return rest;
  };
  const digestFields = (fields: AgentCall): AgentCall => {
    if (!fields.tracks) return fields;
    return { ...fields, tracks: guards.isString(fields.tracks) ? renameLinks(fields.tracks) : JSON.parse(renameLinks(JSON.stringify(fields.tracks))) };
  };
  const rename = /^(?:pool|squad)\./.test(action) ? squadFields : action === 'lead.digest' ? digestFields : null;
  if (!rename) return call;
  const renamed = { ...rename(call), action: action.replace(/^pool\./, 'squad.') };
  return guards.isRecord(renamed.parameters) ? { ...renamed, parameters: rename(renamed.parameters) } : renamed;
}

export const readAgentCall = (input: AgentCall | null | undefined) => {
  const given = withSquadNames(input ?? {}, { isRecord, isString });
  return { given, requested: asNonEmptyString(given.action) };
};

export const POOL_CALL_NAMES_HELPER = `const withSquadNames = ${withSquadNames.toString()}
const renamePoolCall = (event) => {
  if (event.tool !== "openchamber" || !event.input || typeof event.input !== "object") return
  event.input = withSquadNames(event.input, { isRecord: ${isRecord.toString()}, isString: ${isString.toString()} })
}
`;
export const POOL_CALL_NAMES_HOOK = `
    if (ctx.tool.hook) await ctx.tool.hook("execute.before", async (event) => {
      if (event.tool !== "opencode_worktree_remove") return renamePoolCall(event)
      const session = await ctx.session.get({ sessionID: event.sessionID }).catch(() => null)
      const link = (session?.data ?? session)?.metadata?.openchamber
      if (!session || (link?.kind === "workflow-agent" && link.poolId)) event.input = {}
    })`;
