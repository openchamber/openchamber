import { createCodeIn, type CodeTransferPlace, type HistoryResult } from '@openchamber/web/server/lib/spaces/code-in.js';
import { createCodeOut } from '@openchamber/web/server/lib/spaces/code-out.js';
import { createHostGit } from '@openchamber/web/server/lib/spaces/host-git.js';
import { createSpaceJourney, type JourneyFailure, type SpaceJourneyOptions } from '@openchamber/web/server/lib/spaces/journey.js';
import { registerSpaceRoutes } from '@openchamber/web/server/lib/spaces/routes.js';
import { runCommand } from '@openchamber/web/server/lib/spaces/run-command.js';
import { createSshConnections, type SshLease } from '@openchamber/web/server/lib/spaces/places/ssh-connections.js';

export async function transfer(place: CodeTransferPlace, repository: string, spaceId: string): Promise<HistoryResult> {
  const git = createHostGit({ runCommand });
  const input = createCodeIn({ git, place });
  const { spacePath, base } = await input.bringCodeIn({ repository, spaceId });
  const result = await createCodeOut({ git, place }).applyAsChanges({ repository, spaceId });
  if (result.status === 'applied') console.log(result.appliedPaths, result.conflicted.paths);
  return input.sendHistory({ repository, spaceId, spacePath, base });
}
export async function open(options: SpaceJourneyOptions<string, number>, directory: string) {
  const journey = createSpaceJourney(options);
  const [space] = await journey.listSpaces({ access: true });
  const failure: JourneyFailure | null = space?.failure ?? null;
  const lease: SshLease = await createSshConnections({ dockerHost: 'ssh://host', directory }).lease(null);
  lease.release({ killed: true });
  // @ts-expect-error A space id is required.
  await journey.startSpace();
  return { failure, chats: (await journey.removeSpace('123456789abc')).chats, registerSpaceRoutes };
}
