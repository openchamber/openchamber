import { z } from 'zod';
import { spaceMarkSchema } from '@/lib/spaces/spaces-store';
import type { Session } from './model';

export const sessionPageMarksSchema = z.object({ spaces: z.array(spaceMarkSchema).optional(), nodes: z.unknown().optional() });

export type SessionPage = z.infer<typeof sessionPageMarksSchema> & {
  sessions: Session[];
  cursor: { previous?: string; next?: string };
};

export type SessionListOptions = {
  directory?: string | null;
  global?: boolean;
  machineId?: string;
  limit?: number;
  order?: 'asc' | 'desc';
  search?: string;
  cursor?: string;
  parentID?: string | null;
  rootsOnly?: boolean;
};
