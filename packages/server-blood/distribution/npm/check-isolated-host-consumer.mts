import { createCodeIn, type CodeTransferPlace, type HistoryResult } from '@openchamber/web/server/lib/spaces/code-in.js';
import { createCodeOut } from '@openchamber/web/server/lib/spaces/code-out.js';
import { createHostGit } from '@openchamber/web/server/lib/spaces/host-git.js';
import { runCommand } from '@openchamber/web/server/lib/spaces/run-command.js';
import { createSpacesHost, type SpacesHostOptions } from '@openchamber/web/server/lib/spaces/host.js';
import type { JourneyFailure } from '@openchamber/web/server/lib/spaces/journey.js';
import { registerSpaceRoutes, createSwitchController } from '@openchamber/web/server/lib/spaces/routes.js';
import { createSpaceArchive, type SaveArchiveChats } from '@openchamber/web/server/lib/spaces/space-archive.js';
import { createSshConnections, type SshLease } from '@openchamber/web/server/lib/spaces/places/ssh-connections.js';

export async function transfer(place: CodeTransferPlace, repository: string, spaceId: string): Promise<HistoryResult> {
  const git = createHostGit({ runCommand });
  const taken = await createCodeIn({ git, place }).bringCodeIn({ repository, spaceId });
  const result = await createCodeOut({ git, place }).applyAsChanges({ repository, spaceId });
  if (result.status === 'applied') console.log(result.appliedPaths, result.conflicted.paths);
  return createCodeIn({ git, place }).sendHistory({ repository, spaceId, spacePath: taken.spacePath, base: taken.base });
}
export async function open(options: SpacesHostOptions, app: Parameters<typeof registerSpaceRoutes>[0], chats: SaveArchiveChats) {
  const archive = createSpaceArchive({ dataDir: options.dataDir, hostOpenCode: { importChat: async () => {}, removeChat: async () => {} } });
  const host = createSpacesHost({ ...options, archive });
  const { readSwitch, setSwitch } = createSwitchController({ getHost: () => host, setHost: () => {}, buildHost: async () => host, startHost: () => {}, persist: async () => {} });
  registerSpaceRoutes(app, { getJourney: () => host.journey, readSwitch, setSwitch });
  const [space] = await host.journey.listSpaces({ access: true });
  const failure: JourneyFailure | null = space?.failure ?? null;
  const lease: SshLease = await createSshConnections({ dockerHost: 'ssh://host', directory: options.dataDir }).lease(null);
  lease.release({ killed: true });
  // @ts-expect-error A space id is required.
  await host.journey.startSpace();
  return { failure, saved: (await archive.saveChats(chats)).saved };
}
