import { z } from 'zod';
import { binding } from '../../native.js';
import { formatModelSelection } from './config-v2.js';
import type * as API from '../../../contracts/lib/opencode/video-model-config.js';
import type { ReadableConfig } from './config-v2-contracts.js';

const model = /^(?!\.{1,2}\/)[^\s/#{}\p{Cc}]+\/(?!\s|\.{1,2}$)[^#{}\p{Cc}]+(?<!\s)$/u;
export const videoModelUpdateSchema = z.strictObject({ model: z.string().max(512).regex(model).nullable() });
const video = binding<{
  (config: ReadableConfig, format: typeof formatModelSelection): ReturnType<typeof API.readVideoModel>;
  (config: ReadableConfig, format: typeof formatModelSelection, selection: string | null): boolean;
}>('models.video');
export const readVideoModel: typeof API.readVideoModel = config => video(config, formatModelSelection);
export const writeVideoModel: typeof API.writeVideoModel = (config, selection) => video(config, formatModelSelection, selection);
