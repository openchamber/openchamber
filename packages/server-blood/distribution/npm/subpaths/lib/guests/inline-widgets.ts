import { z } from 'zod';
import {
  GUEST_BLOCK_NAME, GUEST_INLINE_WIDGET_ARGS_MAX, GUEST_INLINE_WIDGET_ARG_MAX,
  isGuestApproved, isGuestRequestPath, requestedGuestCapabilities,
} from '@openchamber/sdk';
import { guestInlineWidgetSchema } from '@openchamber/sdk/schemas';
import { binding } from '../../native.js';
import { proxyGuestServiceRequest } from './service.js';
import type { GuestRecord } from './contracts.js';
import type * as API from '../../../contracts/lib/guests/inline-widgets.js';

const request = {
  name: z.string().regex(GUEST_BLOCK_NAME),
  args: z.record(z.string(), z.string().max(GUEST_INLINE_WIDGET_ARG_MAX))
    .refine(args => Object.keys(args).length <= GUEST_INLINE_WIDGET_ARGS_MAX),
  installation: z.strictObject({
    storageId: z.string().max(128).optional(), version: z.string().optional(), revision: z.number().int().optional(),
  }),
};
export const inlineWidgetContentRequestSchema = z.strictObject(request);
export const inlineWidgetActionRequestSchema = z.strictObject({
  ...request, path: z.string().refine(isGuestRequestPath), body: z.json().optional(),
});
export const isInlineWidgetInstallation = binding<typeof API.isInlineWidgetInstallation>('spaces.widgetInstallation');
const approved = binding<(guest: GuestRecord, requested: typeof requestedGuestCapabilities, check: typeof isGuestApproved) =>
  boolean>('spaces.widgetApproved');
export const mayGuestDrawInlineWidgets = (guest: GuestRecord) => approved(guest, requestedGuestCapabilities, isGuestApproved);
type Contribution = NonNullable<GuestRecord['inlineWidgets']>[number];
const lookup = binding<(...args: [...Parameters<typeof API.declaredInlineWidget>, typeof mayGuestDrawInlineWidgets]) =>
  Contribution | null>('spaces.widgetLookup');
type Declared = Parameters<typeof API.declaredInlineWidget>;
export function declaredInlineWidget(guest: Declared[0], name: string, args: Declared[2]) {
  const widget = lookup(guest, name, args, mayGuestDrawInlineWidgets);
  return widget && guest?.service ? { guest: { ...guest, service: guest.service }, widget } : null;
}
export const callInlineWidgetService: typeof API.callInlineWidgetService = (guest, persistPath, idle, call, send = proxyGuestServiceRequest) =>
  send({ guestId: guest.id, guestName: guest.name, packageRoot: guest.packageRoot, service: guest.service,
    granted: guest.capabilityGrants, persistPath, method: 'POST', idleStopMs: guest.service.keepRunning ? undefined : idle, ...call });
export const readInlineWidgetContent: typeof API.readInlineWidgetContent = async (guest, path, input, file, idle, headers, send = proxyGuestServiceRequest) => {
  const answer = await callInlineWidgetService(guest, file, idle, {
    path, body: JSON.stringify(input), timeoutMs: 5000, responseMax: 64000, headers,
  }, send);
  if (answer.status !== 200) return null;
  try { return guestInlineWidgetSchema.safeParse(JSON.parse(answer.body)).data ?? null; }
  catch { return null; }
};
export const runInlineWidgetAction: typeof API.runInlineWidgetAction = async (guest, path, body, file, idle, headers, send = proxyGuestServiceRequest) => {
  const { status } = await callInlineWidgetService(guest, file, idle, {
    path, ...(body !== undefined && { body: JSON.stringify(body) }), responseMax: 16000, headers,
  }, send);
  return status >= 200 && status < 300;
};
