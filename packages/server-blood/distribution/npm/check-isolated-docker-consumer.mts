import type { Duplex } from 'node:stream';
import { createDockerPlace, type DockerPlaceOptions, type SpaceSpec } from '@openchamber/web/server/lib/spaces/places/docker.js';
import { createDockerSetup } from '@openchamber/web/server/lib/spaces/places/docker-setup.js';
import { createDockerTools, type DockerToolsOptions } from '@openchamber/web/server/lib/spaces/places/docker-tools.js';
import { createDockerDisk, parseDockerSize } from '@openchamber/web/server/lib/spaces/places/docker-disk.js';

export async function connect(options: DockerPlaceOptions, tools: DockerToolsOptions, spec: SpaceSpec) {
  const place = createDockerPlace(options);
  const setup = createDockerSetup({ ...options, findProgram: () => options.dockerPath, check: place.check });
  const detail = await setup.describe(await place.check());
  const disk = createDockerDisk({ ...options, ...tools, colimaPath: null, tools: createDockerTools(tools) });
  const bytes: number = parseDockerSize('1GB');
  await place.create(spec);
  const stream: Duplex = await place.connect(spec.id);
  return { stream, detail, bytes, usage: await disk.read() };
}
