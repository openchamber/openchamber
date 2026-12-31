import type { Socket } from 'node:net';
import { createSpaceManager, type SpaceManagerOptions } from '@openchamber/web/server/lib/spaces/manager.js';
import { createMemoryPlace } from '@openchamber/web/server/lib/spaces/places/memory-place.js';
import { createTransferSession, type HostGit } from '@openchamber/web/server/lib/spaces/code-transfer.js';
import { createRegistryToolsSource, toolsContentKey } from '@openchamber/web/server/lib/spaces/tools.js';
import { buildFillInput } from '@openchamber/web/server/lib/spaces/tools-filler.js';
import { buildSpaceNetworkArgs, type HardeningViolation } from '@openchamber/web/server/lib/spaces/hardening.js';

export async function inspect(options: SpaceManagerOptions, id: string, git: HostGit, directory: string) {
  const place = createMemoryPlace();
  const socket: Socket = await place.connect(id);
  const manager = createSpaceManager(options);
  const issues: HardeningViolation[] = await manager.verify(id);
  const transfer = createTransferSession({ git, temporaryDirectory: directory, name: 'code in' });
  const repo: string = await transfer.withHostGit('git_failed', client => transfer.requireWorkTree(client, directory));
  const tools = createRegistryToolsSource({ webVersion: '2.12.1', openCodeVersion: '2.7.0' });
  const key = toolsContentKey(tools, 'local');
  const input: Buffer = buildFillInput({ key, packageJson: tools.packageJson, files: tools.files });
  const argv: string[] = buildSpaceNetworkArgs({ network: 'test', labelArguments: [] });
  return { socket, issues, repo, input, argv };
}
