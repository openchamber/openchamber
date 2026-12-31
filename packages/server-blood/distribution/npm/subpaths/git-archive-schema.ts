import { z } from 'zod';

const required = z.string().min(1);
const text = z.string();
export const submoduleRecordsSchema = z.array(z.object({
  path: required, head: required, branch: text, snapshot: required,
  branches: z.array(z.object({ name: required, commit: required, remote: text, merge: text })),
  tags: z.array(z.object({ name: required, object: required })),
  stash: z.array(z.object({ commit: required, message: text })),
  remotes: z.array(z.object({ name: required, url: text })),
}));
