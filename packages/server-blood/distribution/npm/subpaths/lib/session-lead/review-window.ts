import { z } from 'zod';
import { binding } from '../../native.js';
import { evidenceSchema } from '../../lead-evidence.js';
import { shownEvidenceId, shownId } from '../pools/names.js';
import type * as API from '../../../contracts/lib/session-lead/review-window.js';

export const REVIEW_PAGE_LIMIT = 6500;
const api = { evidenceSchema, shownEvidenceId, shownId, start: z.number().nullish() };
type Window = typeof API.reviewWindow;
const read = binding<(deps: typeof api, ...args: Parameters<Window>) => ReturnType<Window>>('lead.reviewWindow');
export const reviewWindow: Window = read.bind(null, api);
