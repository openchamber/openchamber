import { z } from 'zod';
import type { IconName } from '../icon/icons';

const palette = z.enum(['accent', 'muted', 'paper', 'tint', 'none']);
const icons = [
  'team', 'group', 'terminal', 'mic', 'chat-3', 'image', 'edit', 'history', 'git-branch', 'git-merge',
  'computer', 'server', 'shield', 'cpu', 'code', 'file', 'folder', 'settings-3', 'search', 'stack',
  'bug', 'time', 'window', 'download', 'sparkling',
] as const satisfies readonly IconName[];

const schema = z.strictObject({
  icons: z.array(z.enum(icons)).min(1).max(3),
  paths: z.array(z.strictObject({
    d: z.string().max(512).regex(/^[Mm][MmZzLlHhVvCcSsQqTtAaEe\d., +-]*$/),
    stroke: palette.optional(),
    fill: palette.optional(),
    width: z.number().min(0).max(8).optional(),
    opacity: z.number().min(0).max(1).optional(),
    dashed: z.literal(true).optional(),
    transform: z.string().max(120).regex(/^(?:(?:translate|scale|rotate|skewY)\([-+.,\d ]+\) *){1,4}$/).optional(),
  })).min(1).max(64),
});
export type Presentation = z.infer<typeof schema>;

export const readPresentation = (value?: string): Presentation | undefined => {
  if (!value || value.length > 12_000) return;
  try {
    return schema.safeParse(JSON.parse(value)).data;
  } catch {
    return;
  }
};
