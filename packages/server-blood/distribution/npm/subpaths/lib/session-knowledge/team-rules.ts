import { binding } from '../../native.js';
import { OPERATOR_CHILD_KIND } from '../session-lineage.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import type { createTeamRules as Create } from '../../../contracts/lib/session-knowledge/team-rules.js';
import type { IndexedSession } from '../session-index/index.js';

type Remote = Awaited<ReturnType<Parameters<typeof Create>[0]['remote']>>;
type Member = Omit<Remote[number], 'nodeId'>;
type Batches<T> = Map<string, T[][]>;
const targets = binding<{
  (mode: 'remote', rows: Remote, reconnect: string | undefined, out: Batches<Member>): Batches<Member>;
  (mode: 'local', rows: IndexedSession[], owner: string, out: Batches<IndexedSession>, kind: string): Batches<IndexedSession>;
}>('core.teamTargets');

export const createTeamRules: typeof Create = ({ readTeamRules, local, remote, machines, syncTeam }) => {
  const serialize = createKeyedSerializer();
  return (owner, reconnect) => serialize(owner, async () => {
    const rules = (await readTeamRules(owner))?.trim() ?? '';
    async function update() {
      if (reconnect) return;
      const groups = targets('local', Array.from(local(owner)), owner, new Map(), OPERATOR_CHILD_KIND);
      for (const batch of groups.get(owner) ?? []) {
        const results = await Promise.allSettled(batch.map(row => syncTeam(row.id, row.directory, { owner, rules })));
        if (results.some(result => result.status === 'rejected' || !result.value)) {
          console.warn('[session-knowledge] Could not refresh all team instructions');
        }
      }
    }
    async function send() {
      const port = machines();
      if (!port) return;
      const groups = targets('remote', await remote(owner), reconnect, new Map());
      await Promise.all(Array.from(groups, async ([nodeId, batches]) => {
        for (const members of batches) {
          try {
            await port.call(nodeId, { action: 'workflow-agent.team-rules', input: { directory: '', rules, members } });
          } catch {
            console.warn('[session-knowledge] Team instructions will refresh when the machine reconnects');
            break;
          }
        }
      }));
    }
    await Promise.all([update(), send()]);
  });
};
