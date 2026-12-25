import type { SessionEventNotice } from "openchamber-native";
import { z } from "zod";

import type { SyncEvent } from "@/lib/opencode/events";
import { classifyStreamPayload } from "@/sync/event-pipeline";

const noticeDataSchema = z.object({
  eventCreated: z.number().optional().catch(undefined),
  eventLocation: z.object({ directory: z.string() }).optional().catch(undefined),
  executionEventID: z.string().optional().catch(undefined),
  eventID: z.string().optional().catch(undefined),
}).catchall(z.json());

let sequence = 0;

export function classifyNotice(notice: SessionEventNotice): ReturnType<typeof classifyStreamPayload> {
  const parsed = noticeDataSchema.safeParse(JSON.parse(notice.data));
  if (!parsed.success) return { kind: "events", events: [] };
  const { eventCreated, eventLocation, executionEventID, eventID, ...data } = parsed.data;
  sequence += 1;
  return classifyStreamPayload({
    id: executionEventID ?? eventID ?? `evt_native_${sequence}`,
    type: notice.kind,
    created: eventCreated ?? Date.now(),
    location: eventLocation,
    data,
    properties: data,
  }, undefined);
}

export function noticeEvents(notice: SessionEventNotice): Array<{ directory: string; event: SyncEvent }> {
  const classified = classifyNotice(notice);
  return classified.kind === "events" ? classified.events : [];
}
