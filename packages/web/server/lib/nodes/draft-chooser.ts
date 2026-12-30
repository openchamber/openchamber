import { draftChoice, type AutoSources } from './auto.js';
import type { NodesHost } from './host.js';
import { withinDeadline } from './transport.js';
import { parseNodeKey } from './paths.js';

export function createDraftChooser(sources: Pick<AutoSources, 'local' | 'satelliteStateOf' | 'nodes'> & {
  host: Pick<NodesHost, 'liveOf' | 'known' | 'confirmDraft'>;
  identity: (project: string) => Promise<string | null>;
  localProjects: () => Promise<{ directory: string; identity: string | null }[]>;
  exists: (directory: string) => Promise<boolean>;
  localName: () => string;
}) {
  const { host, identity, localName } = sources;
  return async (project: string, model: string | null, selected?: { id: string; directory: string }) => {
    const choose = async (deadline?: AbortSignal) => {
      const remote = parseNodeKey(project);
      const origin = remote ? host.liveOf(remote.nodeId).projects?.find(p => p.directory === remote.path)?.identity ?? null
        : await identity(project);
      const matches = remote && origin ? (await sources.localProjects()).filter(p => p.identity === origin) : [];
      const directory = remote ? matches.length === 1 ? matches[0]?.directory : undefined : project;
      const local = async () => {
        if (!directory || (selected?.id === 'local' && selected.directory !== directory) ||
          (selected && (!await sources.exists(directory) || (remote && await identity(directory) !== origin)))) {
          return { included: false, running: 0, models: null, unavailableReason: 'could not confirm the local project folder' };
        }
        return sources.local(Boolean(selected));
      };
      return draftChoice({ ...sources, local, nodes: selected ? sources.nodes : host.known, liveOf: host.liveOf },
        directory ?? project, { identity: origin, model, localName: localName() },
        selected && deadline ? { ...selected, read: node => host.confirmDraft(node, deadline) } : undefined);
    };
    if (!selected) return choose();
    const deadline = AbortSignal.timeout(1_500);
    return withinDeadline(AbortSignal.timeout(1_550), () => choose(deadline))
      .catch(() => ({ target: null, passed: [{ name: localName(), reason: 'could not confirm machine availability' }] }));
  };
}
