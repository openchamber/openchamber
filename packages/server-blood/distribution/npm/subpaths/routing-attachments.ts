import { z } from 'zod';
import { binding } from './native.js';
import type { attachmentHint as Hint } from '../contracts/lib/routing/runtime.js';

const attachments = z.object({
  files: z.array(z.object({ uri: z.string().nullish(), name: z.string().nullish() })),
});
const describe = binding<(files: z.output<typeof attachments>['files']) => string>('routing.attachments');
export const attachmentHint: typeof Hint = body => describe(attachments.safeParse(body).data?.files ?? []);
