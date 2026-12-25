import type { MessageShell } from "openchamber-native";
import { z } from "zod";

import type { LastMessageState } from "@/components/chat/sessionErrorNoticeState";
import type { SessionOutcome } from "@/lib/opencode/model";
import type { SessionStoredFailure } from "../ui/session-error-notice";

const endSchema = z.object({
  outcome: z.string().nullish(),
  error: z.object({
    type: z.string(),
    message: z.string(),
    response: z.object({ body: z.string() }).optional().catch(undefined),
  }).nullish().catch(null),
});

export function lastMessageState(last: MessageShell | undefined): LastMessageState {
  if (!last) return null;
  if (last.role !== "assistant") return { role: "user", timestamp: last.created, hasError: false };
  const completed = last.completed ?? 0;
  return { role: "assistant", timestamp: completed > 0 ? completed : last.created, hasError: last.error != null };
}

export function storedFailure(messages: readonly MessageShell[], outcome: SessionOutcome | undefined): SessionStoredFailure | null {
  const end = messages.slice(messages.findLastIndex(({ role }) => role === "user" || role === "assistant") + 1)
    .findLast(({ role, notice }) => role === "idle" && notice != null);
  const record = end?.notice ? endSchema.safeParse(JSON.parse(end.notice)).data : undefined;
  const ended = record?.outcome ?? outcome;
  if (ended !== "failed" && ended !== "interrupted") return null;
  return { outcome: ended, recordedError: ended === "failed" ? record?.error ?? null : null, parentToolError: null };
}
