import type { IndexedSession } from '../session-index/index.js';
import { OPERATOR_CHILD_KIND } from '../session-lineage.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import type { MachineAgentPort } from '../workflows/machine-agents.js';
import type { createSessionKnowledgeRuntime } from './runtime.js';

type Recipient = { owner: string; sessionId: string };

export function createTeamRules({
  readTeamRules, local, remote, machines, syncTeam,
}: {
  readTeamRules: (owner: string) => Promise<string | null>;
  local: (owner: string) => Iterable<IndexedSession>;
  remote: (owner: string) => Promise<Array<Recipient & { nodeId: string }>>;
  machines: () => MachineAgentPort | null;
  syncTeam: ReturnType<typeof createSessionKnowledgeRuntime>['syncTeam'];
}) {
  const serialize = createKeyedSerializer();
  return (owner: string, reconnect?: string) => serialize(owner, async () => {
    const rules = (await readTeamRules(owner))?.trim() ?? '';
    const update = async () => {
      if (reconnect) return;
      const children = [...local(owner)].filter(entry => entry.parentID === owner && !entry.archived
        && (entry.kind === OPERATOR_CHILD_KIND || entry.poolId));
      for (let i = 0; i < children.length; i += 8) {
        const results = await Promise.allSettled(children.slice(i, i + 8).map(({ id, directory }) =>
          syncTeam(id, directory, { owner, rules })));
        if (results.some(r => r.status === 'rejected' || !r.value)) console.warn('[session-knowledge] Could not refresh all team instructions');
      }
    };
    const send = async () => {
      const port = machines();
      if (!port) return;
      const targets = new Map<string, Recipient[]>();
      for (const { nodeId, ...member } of await remote(owner)) {
        if (reconnect && nodeId !== reconnect) continue;
        const members = targets.get(nodeId) ?? [];
        members.push(member);
        targets.set(nodeId, members);
      }
      await Promise.all([...targets].map(async ([nodeId, members]) => {
        for (let i = 0; i < members.length; i += 100) {
          try {
            await port.call(nodeId, { action: 'workflow-agent.team-rules', input: { directory: '', rules, members: members.slice(i, i + 100) } });
          } catch {
            console.warn('[session-knowledge] Team instructions will refresh when the machine reconnects');
            break;
          }
        }
      }));
    };
    await Promise.all([update(), send()]);
  });
}
