import { z } from 'zod';

import { createProjectIdFromPath } from './projectId';
import { runtimeFetch } from './runtime-fetch';

const identitySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('git'),
    id: z.string().min(1),
    remote: z.object({ name: z.string().min(1), url: z.string().min(1) }),
    subpath: z.string(),
    upstream: z.string().min(1).optional(),
  }),
  z.object({ kind: z.literal('path'), id: z.string().min(1) }),
]);

const responseSchema = z.object({
  identity: identitySchema.nullable(),
  sharedWith: z.array(z.string()),
});

export type ProjectIdentityView = z.infer<typeof responseSchema>;

export async function fetchProjectIdentity(projectPath: string): Promise<ProjectIdentityView> {
  const projectId = createProjectIdFromPath(projectPath.trim());
  const response = await runtimeFetch(`/api/projects/${encodeURIComponent(projectId)}/identity`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const parsed = responseSchema.safeParse(await response.json());
  if (!parsed.success) throw new Error('Project identity response has an unexpected shape');
  return parsed.data;
}
