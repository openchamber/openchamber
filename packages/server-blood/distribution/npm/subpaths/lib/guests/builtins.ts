import { readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export const DEFAULT_BUILTIN_ROOT = fileURLToPath(new URL('../../built-in-extensions/', import.meta.url));
export const builtInExtensionSchema = z.object({
  id: z.string().regex(/^openchamber-builtin-[a-z][a-z0-9-]*$/),
  directory: z.string().regex(/^[a-z][a-z0-9-]*$/),
});
export const builtInRegistrySchema = z.object({
  version: z.literal(1), extensions: z.array(builtInExtensionSchema),
}).superRefine(({ extensions }, ctx) => {
  const ids = new Set<string>();
  const dirs = new Set<string>();
  for (const { id, directory } of extensions) {
    if (ids.has(id) || dirs.has(directory)) {
      ctx.addIssue({ code: 'custom', message: 'Built-in extension IDs and directories must be unique' });
    }
    ids.add(id);
    dirs.add(directory);
  }
});
export const isReservedBuiltInId = (id: string) => id.startsWith('openchamber-builtin-');
export async function readBuiltInRegistry(directory = DEFAULT_BUILTIN_ROOT) {
  const root = await realpath(directory);
  const text = await readFile(join(root, 'registry.json'), 'utf8');
  const { extensions } = builtInRegistrySchema.parse(JSON.parse(text));
  return { root, extensions };
}
