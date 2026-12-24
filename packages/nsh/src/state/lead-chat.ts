import { signal } from "nsh";

import { leadPublications } from "@/lib/leadConversation";
import { isLeadSession } from "@/lib/sessionLead";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { getRuntimeKey } from "./runtime-switch";

export const leadActivity = signal<string | null>(null);

export const leadKeyOf = (sessionId: string): string => `${getRuntimeKey()}\n${sessionId}`;

export type LeadChat = { published?: ReturnType<typeof leadPublications> };

export function leadChatOf(sessionId: string | undefined, activity: string | null): LeadChat | null {
  const session = sessionId ? useGlobalSessionsStore.getState().entityById.get(sessionId) : undefined;
  if (!session || !isLeadSession(session) || activity === leadKeyOf(session.id)) return null;
  return { published: leadPublications(session.metadata) };
}

export const sameLeadChat = (a: LeadChat | null, b: LeadChat | null): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
