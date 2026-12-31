import { withinDeadline } from '../../machine-deadline.js';
import { draftChoice, type AutoLive } from './auto.js';
import { parseNodeKey } from './paths.js';

type Sources = Parameters<typeof draftChoice>[0];
type Machine = Awaited<ReturnType<Sources['nodes']>>[number];
type DraftSources = Pick<Sources, 'local' | 'satelliteStateOf' | 'nodes'> & {
  host: { known: Sources['nodes']; liveOf: Sources['liveOf']; confirmDraft(node: Machine, signal: AbortSignal): Promise<AutoLive | null> };
  identity(project: string): Promise<string | null>;
  localProjects(): Promise<{ directory: string; identity: string | null }[]>;
  exists(directory: string): Promise<boolean>;
  localName(): string;
};
export function createDraftChooser(sources: DraftSources) {
  const { host, identity, localName } = sources;
  return async (project: string, model: string | null, selected?: { id: string; directory: string }): ReturnType<typeof draftChoice> => {
    async function choose(signal?: AbortSignal) {
      const remote = parseNodeKey(project);
      const origin = remote ? host.liveOf(remote.nodeId).projects?.find(item => item.directory === remote.path)?.identity ?? null
        : await identity(project);
      const matches = remote && origin ? (await sources.localProjects()).filter(item => item.identity === origin) : [];
      const directory = !remote ? project : matches.length === 1 ? matches[0]?.directory : undefined;
      const local = async () => {
        if (!directory || (selected?.id === 'local' && selected.directory !== directory) ||
          (selected && (!await sources.exists(directory) || (remote && await identity(directory) !== origin)))) {
          return { included: false, running: 0, models: null, unavailableReason: 'could not confirm the local project folder' };
        }
        return sources.local(Boolean(selected));
      };
      return draftChoice({ ...sources, local, liveOf: host.liveOf, nodes: selected ? sources.nodes : host.known },
        directory ?? project, { identity: origin, model, localName: localName() },
        selected && signal ? { ...selected, read: node => host.confirmDraft(node, signal) } : undefined);
    }
    if (!selected) return choose();
    const deadline = AbortSignal.timeout(1500);
    try { return await withinDeadline(AbortSignal.timeout(1550), () => choose(deadline)); }
    catch { return { target: null, passed: [{ name: localName(), reason: 'could not confirm machine availability' }] }; }
  };
}
