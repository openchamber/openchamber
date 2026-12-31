import type { Duplex } from 'node:stream';
import type { RunCommand, SpaceExec } from '@openchamber/web/server/lib/spaces/command-contracts.js';
import { CommandStream, openCommandStream, runCommand } from '@openchamber/web/server/lib/spaces/run-command.js';
import { createSpaceServerChannel, createSpaceToken } from '@openchamber/web/server/lib/spaces/space-server.js';
import { createGatekeeperChannel } from '@openchamber/web/server/lib/spaces/gatekeeper-channel.js';
import { createSpaceSetup } from '@openchamber/web/server/lib/spaces/space-setup.js';
import { createSpaceRecords, type SpaceRecordRead } from '@openchamber/web/server/lib/spaces/space-records.js';
import { createRequestSchema } from '@openchamber/web/server/lib/spaces/journey-requests.js';

export function commands(file: string, onExit: (clean: boolean) => void) {
  const run: RunCommand = runCommand;
  const pipe: CommandStream = openCommandStream(file, [], { onExit: exit => onExit(exit.clean) });
  const duplex: Duplex = pipe.setTimeout(3000).setNoDelay().setKeepAlive();
  return { run, duplex };
}

export async function inspect(id: string, dataDir: string, exec: SpaceExec, input: unknown) {
  const records = createSpaceRecords({ dataDir });
  const setup = createSpaceSetup({ records, exec });
  const parsed = createRequestSchema.parse(input);
  records.write(id, { network: parsed.network, name: parsed.name });
  const saved: SpaceRecordRead = records.read(id);
  if (saved.status !== 'ok') return null;
  const server = createSpaceServerChannel({ exec });
  const control = createGatekeeperChannel({ exec: (key, args, options) => {
    if (options.target !== 'gatekeeper') throw new Error('Unexpected exec target');
    return exec(key, args, { ...options, target: options.target });
  } });
  await control.setNetwork(id, saved.record.network);
  await server.writeToken(id, createSpaceToken());
  const ports: number[] = (await control.readJournal(id)).records.map(record => record.port);
  return { ports, state: setup.describe(id, saved.record)?.state, output: setup.outputOf(saved.record) };
}
