import type { ControlInput } from '../openchamber-control/contracts.js';
interface AgentCall extends ControlInput {
    action?: unknown;
    parameters?: unknown;
    pool?: unknown;
}
type Guards = Pick<typeof import('../shared/guards.js'), 'isRecord' | 'isString'>;
export declare function withSquadNames(call: AgentCall, guards: Guards): AgentCall;
export declare const readAgentCall: (input: AgentCall | null | undefined) => {
    given: AgentCall;
    requested: string | null;
};
export declare const POOL_CALL_NAMES_HELPER: string;
export declare const POOL_CALL_NAMES_HOOK = "\n    if (ctx.tool.hook) await ctx.tool.hook(\"execute.before\", async (event) => {\n      if (event.tool !== \"opencode_worktree_remove\") return renamePoolCall(event)\n      const session = await ctx.session.get({ sessionID: event.sessionID }).catch(() => null)\n      const link = (session?.data ?? session)?.metadata?.openchamber\n      if (!session || (link?.kind === \"workflow-agent\" && link.poolId)) event.input = {}\n    })";
export {};
