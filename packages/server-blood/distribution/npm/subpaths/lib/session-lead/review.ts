import { z } from 'zod';
import { binding } from '../../native.js';
import { reviewResult } from '../../lead-evidence.js';
import { poolDemand } from '../pools/review.js';
import { shownEvidenceId } from '../pools/names.js';
import { boardText, BOARD_LIMIT } from '../work-board/render.js';
import { briefDirection } from './brief-document.js';
import { publishedText } from './summary.js';
import { reviewWindow, REVIEW_PAGE_LIMIT } from './review-window.js';
import type * as API from '../../../contracts/lib/session-lead/review.js';
export type { ReviewActivity } from '../../../contracts/lib/session-lead/review.js';
const api = { reviewResult, poolDemand, shownEvidenceId, boardText, BOARD_LIMIT, briefDirection, publishedText,
  reviewWindow, REVIEW_PAGE_LIMIT, text: z.string() };
type Context = typeof API.reviewContext;
type Records = typeof API.reviewRecords;
const context = binding<(deps: typeof api, ...args: Parameters<Context>) => ReturnType<Context>>('lead.reviewContext');
const records = binding<(deps: typeof api, ...args: Parameters<Records>) => ReturnType<Records>>('lead.reviewRecords');
export const reviewContext: Context = context.bind(null, api);
export const reviewRecords: Records = records.bind(null, api);
