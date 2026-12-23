import { GUEST_BLOCK_NAME, type GuestInlineWidget, GUEST_INLINE_WIDGET_ARG_MAX, GUEST_INLINE_WIDGET_ARGS_MAX, isGuestApproved, isGuestRequestPath, requestedGuestCapabilities } from '@openchamber/sdk';
import { guestInlineWidgetSchema } from '@openchamber/sdk/schemas';
import { z } from 'zod';

import { proxyGuestServiceRequest } from './service.js';
import type { GuestServiceRequest } from './service.js';
import type { GuestRecord, JsonValue } from './contracts.js';

const CONTENT_TIMEOUT_MS = 5_000;
const CONTENT_ANSWER_MAX = 64_000;
const ACTION_ANSWER_MAX = 16_000;

const argsSchema = z.record(z.string(), z.string().max(GUEST_INLINE_WIDGET_ARG_MAX))
  .refine((args) => Object.keys(args).length <= GUEST_INLINE_WIDGET_ARGS_MAX);

const installationSchema = z.object({ storageId: z.string().max(128).optional(), version: z.string().optional(), revision: z.number().int().optional() }).strict();

export const inlineWidgetContentRequestSchema = z.object({ name: z.string().regex(GUEST_BLOCK_NAME), args: argsSchema, installation: installationSchema }).strict();

export const inlineWidgetActionRequestSchema = z.object({
  name: z.string().regex(GUEST_BLOCK_NAME),
  args: argsSchema,
  installation: installationSchema,
  path: z.string().refine(isGuestRequestPath),
  body: z.json().optional(),
}).strict();

export const mayGuestDrawInlineWidgets = (guest: GuestRecord) => Boolean(guest.inlineWidgets?.length)
  && guest.enabled !== false
  && guest.capabilityGrants?.includes('inlineWidgets') === true
  && isGuestApproved({ requested: requestedGuestCapabilities(guest), granted: guest.capabilityGrants });

export const isInlineWidgetInstallation = (guest: GuestRecord, expected: z.infer<typeof installationSchema>) => (
  guest.storageId === expected.storageId && (guest.version || undefined) === expected.version && (guest.revision ?? 0) === (expected.revision ?? 0)
);

type WidgetGuest = GuestRecord & { service: NonNullable<GuestRecord['service']> };

export const declaredInlineWidget = (guest: GuestRecord | null | undefined, name: string, args: Record<string, string>) => {
  if (!guest?.service || !mayGuestDrawInlineWidgets(guest) || !guest.capabilityGrants?.includes('service')) return null;
  const widget = guest.inlineWidgets?.find((candidate) => candidate.name === name);
  if (!widget) return null;
  const keys = Object.keys(args);
  if (keys.length !== widget.args.length || !widget.args.every((arg) => keys.includes(arg))) return null;
  const widgetGuest: WidgetGuest = { ...guest, service: guest.service };
  return { guest: widgetGuest, widget };
};

type ServiceCall = Pick<GuestServiceRequest, 'path' | 'body' | 'timeoutMs' | 'headers'> & { responseMax: number };

export const callInlineWidgetService = (guest: WidgetGuest, persistPath: string, idleStopMs: number, call: ServiceCall, callService = proxyGuestServiceRequest) => callService({
  guestId: guest.id,
  guestName: guest.name,
  packageRoot: guest.packageRoot,
  service: guest.service,
  granted: guest.capabilityGrants,
  persistPath,
  method: 'POST',
  idleStopMs: guest.service.keepRunning ? undefined : idleStopMs,
  ...call,
});

const parseWidget = (text: string): GuestInlineWidget | null => {
  try {
    const widget = guestInlineWidgetSchema.safeParse(JSON.parse(text));
    return widget.success ? widget.data : null;
  } catch {
    return null;
  }
};

export const readInlineWidgetContent = async (guest: WidgetGuest, path: string, request: { name: string; args: Record<string, string> }, persistPath: string, idleStopMs: number, headers?: Record<string, string>, callService = proxyGuestServiceRequest) => {
  const answer = await callInlineWidgetService(guest, persistPath, idleStopMs, {
    path,
    body: JSON.stringify(request),
    timeoutMs: CONTENT_TIMEOUT_MS,
    responseMax: CONTENT_ANSWER_MAX,
    headers,
  }, callService);
  return answer.status === 200 ? parseWidget(answer.body) : null;
};

export const runInlineWidgetAction = async (guest: WidgetGuest, path: string, body: JsonValue | undefined, persistPath: string, idleStopMs: number, headers?: Record<string, string>, callService = proxyGuestServiceRequest) => {
  const answer = await callInlineWidgetService(guest, persistPath, idleStopMs, {
    path,
    ...(body !== undefined && { body: JSON.stringify(body) }),
    responseMax: ACTION_ANSWER_MAX,
    headers,
  }, callService);
  return answer.status >= 200 && answer.status < 300;
};
