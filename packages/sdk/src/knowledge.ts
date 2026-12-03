import type { GuestLoadState } from './workspace.ts';
import type { Envelope, GuestCall } from './wire.ts';

export const GUEST_KNOWLEDGE_LIST_MAX = 200;
export const GUEST_KNOWLEDGE_ID_MAX = 1024;

export type GuestKnowledgePlan = {
  id: string;
  title: string;
  source: 'personal' | 'shared';
  createdAt: number;
  progress: { done: number; total: number } | null;
  sessionId: string | null;
};

export type GuestKnowledgeTodo = {
  id: string;
  text: string;
  completed: boolean;
  createdAt: number;
  planId: string | null;
  dependsOn: string[];
};

export type GuestKnowledgeSnapshot = {
  kind: 'knowledge';
  projectId: string;
  state: GuestLoadState;
  plansTotal: number;
  todosTotal: number;
  complete: boolean;
  plans: GuestKnowledgePlan[];
  todos: GuestKnowledgeTodo[];
};

export type GuestKnowledgeListOptions = { plansOffset?: number; todosOffset?: number };
export type GuestKnowledgeListRequest = { projectId: string } & GuestKnowledgeListOptions;
export type GuestKnowledgePlanRequest = { projectId: string; planId: string };
export type GuestKnowledgeSubscription = { subscriptionId: string; projectId: string };
export type GuestKnowledgePlanContent = { id: string; title: string; body: string };

export type HostKnowledgeMessage = Envelope & { type: 'knowledge'; payload: { subscriptionId: string; snapshot: GuestKnowledgeSnapshot } };
export type GuestKnowledgeListMessage = GuestCall<'knowledge-list', GuestKnowledgeListRequest>;
export type GuestKnowledgeSubscribeMessage = GuestCall<'knowledge-subscribe', GuestKnowledgeSubscription>;
export type GuestKnowledgeUnsubscribeMessage = GuestCall<'knowledge-unsubscribe', { subscriptionId: string }>;
export type GuestKnowledgeReadPlanMessage = GuestCall<'knowledge-read-plan', GuestKnowledgePlanRequest>;
export type GuestKnowledgeOpenPlanMessage = GuestCall<'knowledge-open-plan', GuestKnowledgePlanRequest>;

export type GuestKnowledgeMessage =
  | GuestKnowledgeListMessage
  | GuestKnowledgeSubscribeMessage
  | GuestKnowledgeUnsubscribeMessage
  | GuestKnowledgeReadPlanMessage
  | GuestKnowledgeOpenPlanMessage;

export type GuestKnowledgeResult = GuestKnowledgeSnapshot | GuestKnowledgePlanContent;
