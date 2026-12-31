import { posix, win32 } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/message-queue/attachments.js';
export type { QueuedAttachment, PublicQueuedAttachment } from '../../../contracts/lib/message-queue/attachments.js';

const parse = binding<(input: Parameters<typeof API.parseAttachment>[0], generate: () => string) => API.QueuedAttachment | null>('mqSchedule.attachment');
const wire = binding<(item: API.QueuedAttachment, windows: typeof win32.basename, unix: typeof posix.basename) => string>('mqSchedule.wireName');
const generate = () => `attachment-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
export const parseAttachment: typeof API.parseAttachment = z.unknown().transform(input => parse(input, generate)).parse;
export const attachmentWireName: typeof API.attachmentWireName = item => wire(item, win32.basename, posix.basename);
export const toPublicAttachment: typeof API.toPublicAttachment = ({ dataUrl: _data, original: _original, ...visible }) => visible;
