import { binding } from '../../../native.js';
import { spaceErrorProperty } from '../errors.js';
import { labelFilterArgs, parseSpaceLabels, ROLE_VOLUME } from '../labels.js';
import { parseDockerJson } from './docker-wire.js';
import type { DockerRemovalFailure } from './docker-engine.js';
import type * as Disk from '../../../../contracts/lib/spaces/places/docker-disk.js';
export type { DockerDiskOptions, ImagePullState, KeptResource } from '../../../../contracts/lib/spaces/places/docker-disk.js';

export const parseDockerSize = binding<typeof Disk.parseDockerSize>('isolated.dockerSize');
type Image = { name: string; bytes: number; inUse: boolean; tags: string[] };
type Usage = Map<string, { bytes: number; links: number }>;
type Tools = Awaited<ReturnType<Disk.DockerDiskOptions['tools']['listOurs']>>;
const totals = binding<(volumes: Usage, tools: Tools, spaces: { name: string; spaceId: string }[], current: Image | null,
  retired: Image[], pulling: Disk.ImagePullState) => Awaited<ReturnType<ReturnType<typeof Disk.createDockerDisk>['read']>>>('isolated.diskTotals');
const query = 60000;
export const createDockerDisk: typeof Disk.createDockerDisk = ({
  engine, runCommand, colimaPath, owner, image, retiredImages = [], tools, imagePullState = () => ({ pulling: false, failure: null }),
}) => {
  async function measure() {
    const [json, ours, entries] = await Promise.all([
      engine.docker(['system', 'df', '--verbose', '--format', '{{json .}}'], query),
      tools.listOurs(), engine.findByLabel('volume', labelFilterArgs({ owner })),
    ]);
    const usage = parseDockerJson<'system df'>(json);
    const volumes: Usage = new Map();
    for (const volume of usage?.Volumes ?? []) volumes.set(String(volume.Name), {
      bytes: parseDockerSize(volume.Size), links: Number.parseInt(String(volume.Links), 10) || 0,
    });
    const sizes = new Map(usage?.Images?.map(entry => [String(entry.ID), parseDockerSize(entry.UniqueSize)]));
    const spaces = entries.flatMap(volume => {
      const labels = parseSpaceLabels(volume.Labels);
      return labels?.owner === owner && labels.role === ROLE_VOLUME ? [{ spaceId: labels.id, name: String(volume.Name) }] : [];
    });
    async function inspect(name: string) {
      const entry = await engine.inspect('image', name);
      if (!entry) return null;
      const refs = await engine.docker(['ps', '--all', '--filter', `ancestor=${name}`, '--format', '{{.Names}}'], query);
      return { name, bytes: sizes.get(String(entry.Id)) ?? 0, inUse: Boolean(refs.trim()), tags: entry.RepoTags ?? [] };
    }
    const [current, old] = await Promise.all([inspect(image), Promise.all(retiredImages.map(inspect))]);
    const retired = old.filter((entry): entry is Image => !!entry && entry.tags.every(tag => tag === entry.name));
    return { volumes, ours, spaces, current, retired };
  }
  async function trim() {
    const skip = { state: 'skipped' };
    if (!colimaPath) return skip;
    try {
      const info = await engine.run(['info', '--format', '{{json .Name}}'], query);
      if (info.code) return skip;
      const profile = /^colima(?:-([A-Za-z0-9._-]+))?$/.exec(String(parseDockerJson<'info name'>(info.stdout)));
      if (!profile) return skip;
      const result = await runCommand(colimaPath, ['ssh', '--profile', profile[1] ?? 'default', '--', 'sudo', '-n', 'fstrim', '--all'], { timeoutMs: 120000 });
      return result.code === 0 ? { state: 'trimmed' } : { state: 'failed', message: result.stderr.trim().slice(-500) || `exit code ${result.code}` };
    } catch (error) { return { state: 'failed', message: spaceErrorProperty(error, 'message') ?? String(error) }; }
  }
  return {
    async read() {
      const { volumes, ours, spaces, current, retired } = await measure();
      return totals(volumes, ours, spaces, current, retired, imagePullState());
    },
    async cleanUp() {
      const { volumes, ours, current, retired } = await measure();
      const kept: Disk.KeptResource[] = [];
      let freedBytes = 0;
      let changed = false;
      function record(kind: string, name: string, bytes: number, error: DockerRemovalFailure | null) {
        if (!error) { freedBytes += bytes; changed = true; return; }
        const busy = /\bis in use\b|\bbeing used by\b|\bmust be forced\b|\bcontainer is running\b/i.test(String(error.message));
        kept.push({ kind, name, reason: busy ? 'in_use' : 'failed', message: error.message });
      }
      for (const name of ours.oneShots) record('container', name, 0, await engine.removeStoppedContainer(name));
      for (const name of ours.volumes) if (name !== ours.current) {
        record('tools', name, volumes.get(name)?.bytes ?? 0, await engine.removeOne('volume', name));
      }
      for (const entry of [current, ...retired]) if (entry) {
        record('image', entry.name, entry.bytes, await engine.removeOne('image', entry.name));
      }
      return { freedBytes, kept, machine: changed ? await trim() : { state: 'skipped' } };
    },
  };
};
