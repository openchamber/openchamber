import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { binding } from '../../native.js';
import { createdSessionSchema, dreamRequest, messagesSchema, readTurnFailure } from '../agent-memory/dreaming.js';
import { reviewPage, reviewResult } from './review-contract.js';
import { REVIEW_PAGE_LIMIT } from './review-window.js';
import { REVIEW_AGENT, REVIEW_SYSTEM, reviewPermissions } from '../opencode/review-plugin.js';
import { waitForPluginList } from '../opencode/location-plugins.js';
import type * as API from '../../../contracts/lib/session-lead/review-session.js';

const text = z.string();
const agent = z.literal(REVIEW_AGENT);
export const reviewCallback = z.strictObject({ sessionID: text, tool: z.enum(['review_read', 'review_submit']), input: z.json() });
const api = {
  delay, createdSessionSchema, dreamRequest, messagesSchema, readTurnFailure, reviewPage, reviewResult,
  REVIEW_PAGE_LIMIT, REVIEW_AGENT, reviewPermissions, waitForPluginList, json: z.json(),
  agent: z.object({ data: z.object({ id: agent, hidden: z.literal(true), system: z.literal(REVIEW_SYSTEM) }) }),
  privateReview: z.object({ id: text, agent, metadata: z.object({ hidden: z.literal(true), openchamber: z.object({
    kind: z.literal('lead-review'), expires: z.number(),
  }) }) }),
  plugins: z.object({ data: z.array(z.unknown()) }),
  states: z.object({ data: z.record(text, z.unknown()) }),
  created: (providerID: string, id: string) => z.object({ data: z.object({ agent, model: z.object({
    providerID: z.literal(providerID), id: z.literal(id), variant: text.nullish(),
  }) }) }),
};
type Create = typeof API.createReviewSessions;
const create = binding<(options: Parameters<Create>[0], deps: typeof api) => ReturnType<Create>>('lead.reviewSessions');
export const createReviewSessions: Create = options => create(options, api);
