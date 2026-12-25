import { Notifications } from "nsh";
import { z } from "zod";

import { sessionLinkForNotification, workflowRunLink } from "./links";

const DEDUPE_MS = 5000;

export type TrackerItemTarget = { url: string; directory: string | null; runtimeKey: string };

export function trackerItemTarget(itemUrl: string, directory: string | null, runtimeKey: string): TrackerItemTarget | null {
  const parsed = z.url({ protocol: /^https?$/ }).safeParse(itemUrl.trim());
  if (!parsed.success) return null;
  const url = new URL(parsed.data);
  if (url.username || url.password) return null;
  return { url: url.href, directory: directory?.trim() || null, runtimeKey };
}

const optionalText = z.string().trim().optional().catch(undefined);

const notificationSchema = z.object({
  title: optionalText,
  body: z.string().optional().catch(undefined),
  sessionId: optionalText,
  runtimeKey: optionalText,
  messageId: optionalText,
  tag: optionalText,
  kind: optionalText,
  workflowRunId: optionalText,
  directory: optionalText,
  itemUrl: optionalText,
  requireHidden: z.boolean().optional().catch(undefined),
  require_hidden: z.boolean().optional().catch(undefined),
});

export const notificationInputSchema = z.looseObject({ payload: z.unknown().optional() }).catch({}).transform((input) => {
  const nested = z.looseObject({}).safeParse(input.payload);
  return notificationSchema.parse(nested.success ? { ...input, ...nested.data } : input);
});

export type NotificationInput = z.infer<typeof notificationInputSchema>;

export class DesktopNotifications {
  private readonly claims = new Map<string, number>();
  private readonly bySession = new Map<string, string[]>();
  private readonly trackers = new Map<string, TrackerItemTarget>();
  private serial = 0;
  private badge = 0;

  async show(payload: NotificationInput, runtimeKey: string): Promise<void> {
    if (!this.claim(payload)) return;
    const sessionId = payload.sessionId ?? "";
    this.serial += 1;
    const workflowRunId = payload.workflowRunId ?? "";
    const directory = payload.directory ?? "";
    const link = sessionId
      ? sessionLinkForNotification({ sessionId, runtimeKey, messageId: payload.messageId })
      : workflowRunId && directory ? workflowRunLink({ runId: workflowRunId, directory, runtimeKey }) : "";
    const id = `${this.serial}|${link}`;
    const tracker = sessionId ? null : trackerItemTarget(payload.itemUrl ?? "", directory || null, runtimeKey || "local");
    if (tracker) {
      this.trackers.set(id, tracker);
      for (const key of [...this.trackers.keys()].slice(0, -50)) this.trackers.delete(key);
    }
    const shown = await Notifications.show({ id, title: payload.title || "OpenChamber", body: payload.body ?? "", silent: false });
    if (shown && sessionId) this.bySession.set(sessionId, [...(this.bySession.get(sessionId) ?? []), id]);
  }

  async setBadge(count: number): Promise<void> {
    if (count === this.badge) return;
    this.badge = count;
    await Notifications.setBadge(count);
  }

  async clear(sessionId: string): Promise<void> {
    const ids = this.bySession.get(sessionId);
    if (!ids) return;
    this.bySession.delete(sessionId);
    await Promise.all(ids.map((id) => Notifications.close(id)));
  }

  takeTracker(id: string): TrackerItemTarget | null {
    const tracker = this.trackers.get(id) ?? null;
    this.trackers.delete(id);
    return tracker;
  }

  pressed(id: string): void {
    for (const [sessionId, ids] of this.bySession) {
      const left = ids.filter((entry) => entry !== id);
      if (left.length) this.bySession.set(sessionId, left);
      else this.bySession.delete(sessionId);
    }
  }

  private claim(payload: NotificationInput): boolean {
    const key = payload.tag || [payload.sessionId, payload.kind, payload.title, payload.body?.trim()].filter(Boolean).join("|");
    if (!key) return true;
    const now = Date.now();
    for (const [claimKey, at] of this.claims) {
      if (now - at > DEDUPE_MS) this.claims.delete(claimKey);
    }
    if (now - (this.claims.get(key) ?? 0) < DEDUPE_MS) return false;
    this.claims.set(key, now);
    return true;
  }
}
