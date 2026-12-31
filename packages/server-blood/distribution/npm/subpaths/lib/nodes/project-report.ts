import { z } from 'zod';

const text = z.string();
const worktree = z.object({
  directory: text, branch: text.nullable(), title: text.optional(),
  pinnedAt: z.number().optional(), pinList: text.optional(),
});
const project = z.object({
  projectId: text.optional(), directory: text, name: text, icon: text.optional(), color: text.optional(),
  identity: text.nullable(), identityUnread: z.boolean().optional(), prefix: text.optional(),
  worktreesUnread: z.boolean().optional(), defaultBranch: text.nullable(), worktrees: z.array(worktree),
});
const sidebar = z.object({ sections: z.array(z.unknown()), hiddenSections: z.array(text) });
const roots = z.array(text).transform(items => Array.from(new Set(items.filter(item => item.length <= 1024))).slice(0, 8));
export const projectsSchema = z.object({
  projects: z.array(project), sidebar: sidebar.optional().catch(undefined), chatsRoots: roots.optional().catch(undefined),
});
export type NodeProjectEntry = z.infer<typeof project>;
export type NodeSidebarEntry = z.infer<typeof sidebar>;
