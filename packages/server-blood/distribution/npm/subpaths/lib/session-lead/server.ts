import { z } from 'zod';
import { asNonEmptyString } from '../shared/guards.js';
import { readSessionModel } from '../session-warming/runtime.js';
import { createLeadActions } from './actions.js';
import { createChatReplies } from './chat-replies.js';
import { createPublications } from './publication.js';
import { createPublishReminder } from './publish-reminder.js';
import { leadBriefEntry } from './brief-entry.js';
import { createLeadBriefStore } from './brief-store.js';
import { createLeadHandover } from './handover.js';
import { createOpenCodeClient } from '../openchamber-sessions/opencode-client.js';
import { dropInheritedReportRule, inheritedFromParentPatch } from '../openchamber-sessions/fork-inheritance.js';
import { readLead } from './metadata.js';
import { summaryFacts, userLanguage } from './summary.js';
import { createDirections } from './directions.js';
import { createRoster } from './roster.js';
import { createReviewSessions, reviewCallback } from './review-session.js';
import { reviewRecords } from './review.js';
import { createSessionActivityProbe } from '../opencode/session-activity.js';
import { createSessionLeadRuntime } from './runtime.js';
import { createLeadJournal, replySchema } from './journal.js';
import { createLeadOverview } from './overview.js';
import { createStrategy } from './strategy.js';
import { DEFAULT_LANGUAGE, resolveLanguage } from '../walkthrough/languages.js';
import { createLeadTeam } from './team.js';
import { createTeamStatus } from './team-status.js';
import { createWorkBoard } from '../work-board/board.js';
import { createUserBoard } from '../work-board/user-board.js';
import { observedTeam, ownSessionsSchema } from '../work-board/observe.js';
import { isSessionNotFound } from '../openchamber-sessions/session-metadata-store.js';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/session-lead/server.js';

const answer = z.object({ openchamberLeadAnswer: replySchema });
const api = {
  asNonEmptyString, readSessionModel, createLeadActions, createChatReplies, createPublications, createPublishReminder,
  leadBriefEntry, createLeadBriefStore, createLeadHandover, createOpenCodeClient, dropInheritedReportRule,
  inheritedFromParentPatch, readLead, summaryFacts, userLanguage, createDirections, createRoster, createReviewSessions,
  reviewCallback, reviewRecords, createSessionActivityProbe, createSessionLeadRuntime, createLeadJournal,
  createLeadOverview, createStrategy, DEFAULT_LANGUAGE, resolveLanguage, createLeadTeam, createTeamStatus,
  createWorkBoard, createUserBoard, observedTeam, ownSessionsSchema, isSessionNotFound,
  savedRecap: z.object({ generated: z.number().int().nonnegative(), summary: z.string().min(1) }),
  children: z.object({ sessions: z.array(z.object({ id: z.string(), title: z.string().optional(), status: z.object({ type: z.string() }).optional() })) }),
  queued: z.object({ type: z.literal('synthetic'), payload: z.object({ metadata: answer }) }),
  delivered: z.object({ type: z.literal('synthetic'), id: z.string(), metadata: answer }),
};
type Create = typeof API.createSessionLeadServer;
const create = binding<(options: Parameters<Create>[0], deps: typeof api) => ReturnType<Create>>('lead.server');
export const createSessionLeadServer: Create = options => create(options, api);
