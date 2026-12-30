import { z } from 'zod';

const projectSchema = z.object({
  projectId: z.string().optional(),
  directory: z.string(),
  name: z.string(),
  icon: z.string().optional(),
  color: z.string().optional(),
  identity: z.string().nullable(),
  identityUnread: z.boolean().optional(),
  prefix: z.string().optional(),
  worktreesUnread: z.boolean().optional(),
  defaultBranch: z.string().nullable(),
  worktrees: z.array(z.object({ directory: z.string(), branch: z.string().nullable(), title: z.string().optional(), pinnedAt: z.number().optional(), pinList: z.string().optional() })),
});
const sidebarSchema = z.object({ sections: z.array(z.unknown()), hiddenSections: z.array(z.string()) });
const chatsRootsSchema = z.array(z.string()).transform((roots) => [...new Set(roots.filter((root) => root.length <= 1024))].slice(0, 8));
export const projectsSchema = z.object({ projects: z.array(projectSchema), sidebar: sidebarSchema.optional().catch(undefined), chatsRoots: chatsRootsSchema.optional().catch(undefined) });

export type NodeProjectEntry = z.infer<typeof projectSchema>;
export type NodeSidebarEntry = z.infer<typeof sidebarSchema>;
