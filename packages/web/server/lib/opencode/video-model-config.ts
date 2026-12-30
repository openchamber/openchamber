import { z } from 'zod';
import { isBoolean, isRecord } from '../shared/guards.js';
import { formatModelSelection } from './config-v2.js';
import type { ReadableConfig } from './config-v2-contracts.js';

const MODEL = /^(?!\.{1,2}\/)[^\s/#{}\p{Cc}]+\/(?!\s|\.{1,2}$)[^#{}\p{Cc}]+(?<!\s)$/u;

export const videoModelUpdateSchema = z.strictObject({
  model: z.string().max(512).regex(MODEL).nullable(),
});

function videoFields(config: ReadableConfig) {
  if (config.experimental !== undefined && !isRecord(config.experimental)) throw new Error('Invalid experimental settings');
  const experimental = { ...config.experimental };
  const video = experimental.video_generate;
  if (video !== undefined && !isBoolean(video) && !isRecord(video)) throw new Error('Invalid video settings');
  return { experimental, video };
}

export function readVideoModel(config: ReadableConfig) {
  const { video } = videoFields(config);
  return { disabled: video === false, model: isRecord(video) ? formatModelSelection(video.model) : null };
}

export function writeVideoModel(config: ReadableConfig, model: string | null) {
  const { experimental, video } = videoFields(config);
  if (video === false && model !== null) throw new Error('Video generation is disabled');
  const options = isRecord(video) ? { ...video } : {};
  if (model === null) {
    if (!Object.hasOwn(options, 'model')) return false;
    delete options.model;
  } else {
    if (formatModelSelection(options.model) === model) return false;
    options.model = model;
  }
  if (Object.keys(options).length) experimental.video_generate = options;
  else delete experimental.video_generate;
  if (Object.keys(experimental).length) config.experimental = experimental;
  else delete config.experimental;
  return true;
}
