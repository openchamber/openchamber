import { z } from 'zod';

export type QuickMessage = {
  id: string;
  name: string;
  text: string;
  projectId?: string;
};

export const QUICK_MESSAGES_MAX = 50;
export const QUICK_MESSAGE_NAME_MAX = 80;
export const QUICK_MESSAGE_TEXT_MAX = 10_000;

const CELL_MIN_WIDTH = 112;
const MANAGE_WIDTH = 44;
const MORE_WIDTH = 72;

const quickMessageSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(QUICK_MESSAGE_NAME_MAX),
  text: z.string().max(QUICK_MESSAGE_TEXT_MAX).refine((text) => text.trim().length > 0),
  projectId: z.string().min(1).optional(),
});

export const quickMessagesSchema = z
  .array(z.unknown())
  .transform((entries) => {
    const byId = new Map<string, QuickMessage>();
    for (const entry of entries) {
      const parsed = quickMessageSchema.safeParse(entry);
      if (parsed.success && !byId.has(parsed.data.id)) byId.set(parsed.data.id, parsed.data);
    }
    return [...byId.values()].slice(0, QUICK_MESSAGES_MAX);
  });

export const quickMessagesForProject = (messages: readonly QuickMessage[], projectId: string | null): QuickMessage[] =>
  messages.filter((message) => message.projectId === undefined || message.projectId === projectId);

export const countShownQuickMessages = (total: number, width: number): number => {
  if (total === 0 || width <= 0) return 0;
  const withoutMore = Math.max(1, Math.floor((width - MANAGE_WIDTH) / CELL_MIN_WIDTH));
  if (total <= withoutMore) return total;
  return Math.max(1, Math.floor((width - MANAGE_WIDTH - MORE_WIDTH) / CELL_MIN_WIDTH));
};

export const shortenMiddle = (name: string, fits: (candidate: string) => boolean): string => {
  if (fits(name)) return name;
  const characters = Array.from(name);
  let low = 2;
  let high = characters.length - 1;
  let best = '…';
  while (low <= high) {
    const keep = Math.floor((low + high) / 2);
    const start = characters.slice(0, Math.ceil(keep / 2)).join('').trimEnd();
    const end = characters.slice(characters.length - Math.floor(keep / 2)).join('').trimStart();
    const candidate = `${start}…${end}`;
    if (fits(candidate)) {
      best = candidate;
      low = keep + 1;
    } else {
      high = keep - 1;
    }
  }
  return best;
};
