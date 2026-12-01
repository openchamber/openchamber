import { guestKnowledgeMessages, hostKnowledgeMessage, knowledgeResults } from './knowledge-schemas.ts';
import { guestWorkflowMessages, hostWorkflowRunsMessage, workflowRunsSnapshot } from './workflows-schemas.ts';

export const guestReadMessages = [...guestKnowledgeMessages, ...guestWorkflowMessages] as const;
export const hostReadMessages = [hostKnowledgeMessage, hostWorkflowRunsMessage] as const;
export const hostReadResults = [...knowledgeResults, workflowRunsSnapshot] as const;
