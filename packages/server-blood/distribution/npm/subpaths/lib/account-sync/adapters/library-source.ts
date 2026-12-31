import { z } from 'zod';

const source = z.string().regex(/^(?:https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?\/|git@[A-Za-z0-9.-]+:)?[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+(?:#[A-Za-z0-9._/-]+)?$/)
  .refine(text => !text.includes('..'));
export const isPortableRepoSource = (value: string) => source.safeParse(value).success;
