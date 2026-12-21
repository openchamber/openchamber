import { z } from 'zod';
import { isVSCodeRuntime } from '@/lib/desktop';
import { runtimeFetch } from '@/lib/runtime-fetch';

const submoduleWorkSchema = z.object({ uncommitted: z.array(z.string()), unpushed: z.array(z.string()) });

const lacksRoute = (response: Response) => response.status === 404 || response.status === 405
  || (response.ok && (response.headers.get('content-type') ?? '').includes('text/html'));

export async function readWorktreeSubmoduleWork(directory: string): Promise<z.infer<typeof submoduleWorkSchema>> {
  if (isVSCodeRuntime()) return { uncommitted: [], unpushed: [] };
  const response = await runtimeFetch('/api/git/worktrees/submodule-work', { query: { directory } });
  if (lacksRoute(response)) return { uncommitted: [], unpushed: [] };
  if (!response.ok) throw new Error('Failed to read the work in the worktree submodules');
  return submoduleWorkSchema.parse(await response.json());
}
