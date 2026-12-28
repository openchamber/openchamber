import { z } from 'zod';
import { HOST_REQUEST_ERROR_CODES, OPEN_SESSION_PLACEMENTS, PROJECT_KNOWLEDGE_TABS } from '@openchamber/sdk';
import { guestItemSchema } from '@openchamber/sdk/schemas';
import { ROUTED_CONTEXT_ACTIONS } from './routing';

const CONTEXT_WINDOW_CHANNEL = 'openchamber.context-window';

const nullableString = z.string().nullable().catch(null);

const draftSchema = z.object({
  draftId: z.number(),
  open: z.boolean(),
  target: z.enum(['project', 'chat']).catch('project'),
  selectedProjectId: nullableString.optional(),
  directoryOverride: nullableString,
  bootstrapPendingDirectory: nullableString.optional(),
  preparedChatDirectory: nullableString.optional(),
  parentID: nullableString,
});

const inlineTargetSchema = z.object({ directory: z.string(), sessionKey: z.string() });

const attachmentTargetSchema = z.object({ runtimeKey: z.string(), directory: z.string(), sessionId: z.string().nullable() });

const followStateSchema = z.object({
  effectiveDirectory: nullableString,
  directory: nullableString,
  sessionId: nullableString,
  sessionDirectory: nullableString,
  draft: draftSchema.nullable().catch(null),
  composerAddress: z.object({ inline: inlineTargetSchema.nullable(), attachments: attachmentTargetSchema.nullable() }).nullable().catch(null),
});

export type ContextWindowFollowState = z.infer<typeof followStateSchema>;

const attachedFileSchema = z.object({
  id: z.string(),
  file: z.instanceof(File),
  dataUrl: z.string(),
  mimeType: z.string(),
  filename: z.string(),
  size: z.number(),
  source: z.enum(['local', 'server', 'vscode']),
  serverPath: z.string().optional(),
  vscodePath: z.string().optional(),
  vscodeSource: z.enum(['file', 'selection']).optional(),
  agentPath: z.string().optional(),
  sourceDocumentId: z.string().optional(),
  saveOnSend: z.boolean().optional(),
  saveCopyOnSend: z.boolean().optional(),
  original: z.object({ mimeType: z.string(), dataUrl: z.string(), saveOnSend: z.boolean().optional() }).optional(),
});

const guestSideChatSchema = z.strictObject({
  sessionId: z.string(), sessionDirectory: z.string(), title: z.string(), messageId: z.string().optional(),
});

export type GuestSideChat = z.infer<typeof guestSideChatSchema>;

const guestSurfaceDestinationSchema = z.union([
  guestSideChatSchema,
  z.strictObject({ tab: z.enum(PROJECT_KNOWLEDGE_TABS) }),
  z.strictObject({ guestId: z.string(), installationKey: z.string(), item: guestItemSchema }),
]);

export type GuestSurfaceDestination = z.infer<typeof guestSurfaceDestinationSchema>;

export const contextWindowMessageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('panel-hello'), ownerId: z.string() }),
  z.object({ kind: z.literal('panel-gone'), ownerId: z.string() }),
  z.object({ kind: z.literal('panel-returned'), ownerId: z.string() }),
  z.object({ kind: z.literal('owner-hello'), ownerId: z.string(), instance: z.string() }),
  z.object({ kind: z.literal('owner-taken'), ownerId: z.string(), instance: z.string() }),
  z.object({ kind: z.literal('owner-gone'), ownerId: z.string() }),
  z.object({ kind: z.literal('close'), ownerId: z.string() }),
  z.object({ kind: z.literal('return'), ownerId: z.string() }),
  z.object({ kind: z.literal('focus-composer'), ownerId: z.string() }),
  z.object({ kind: z.literal('pending-text'), ownerId: z.string(), text: z.string() }),
  z.object({
    kind: z.literal('ask-about-page'),
    ownerId: z.string(),
    runtimeKey: z.string(),
    sessionId: z.string().nullable(),
    draftId: z.number().nullable(),
    page: z.object({ receivedId: z.string().min(1), host: z.string(), title: z.string().nullable(), opened: z.boolean() }),
  }),
  z.object({ kind: z.literal('prefs'), ownerId: z.string(), fields: z.record(z.string(), z.unknown()) }),
  z.object({ kind: z.literal('follow'), ownerId: z.string(), state: followStateSchema }),
  z.object({ kind: z.literal('action'), ownerId: z.string(), action: z.enum(ROUTED_CONTEXT_ACTIONS), args: z.array(z.unknown()) }),
  z.object({
    kind: z.literal('guest-open-surface'),
    ownerId: z.string(),
    requestId: z.string(),
    directory: z.string().min(1),
    runtimeKey: z.string(),
    expiresAt: z.number(),
    destination: guestSurfaceDestinationSchema,
  }),
  z.object({
    kind: z.literal('guest-surface-opened'),
    ownerId: z.string(),
    requestId: z.string(),
    result: z.discriminatedUnion('ok', [
      z.object({ ok: z.literal(true) }),
      z.object({
        ok: z.literal(false), code: z.enum(HOST_REQUEST_ERROR_CODES), message: z.string(), superseded: z.literal(true).optional(),
      }),
    ]),
  }),
  z.object({
    kind: z.literal('attach'),
    ownerId: z.string(),
    requestId: z.string(),
    file: z.instanceof(Blob),
    name: z.string(),
    target: attachmentTargetSchema.nullable(),
    options: z.object({ shared: z.boolean().optional(), saveOnSend: z.enum(['reference', 'copy']).optional() }).optional(),
  }),
  z.object({ kind: z.literal('attached'), ownerId: z.string(), requestId: z.string(), files: z.array(attachedFileSchema).nullable().catch(null) }),
  z.object({
    kind: z.literal('save-comment-edits'),
    ownerId: z.string(),
    requestId: z.string(),
    expiresAt: z.number(),
    target: inlineTargetSchema,
    attachments: attachmentTargetSchema.nullable(),
  }),
  z.object({ kind: z.literal('comment-edits-saving'), ownerId: z.string(), requestId: z.string() }),
  z.object({
    kind: z.literal('comment-edits-saved'),
    ownerId: z.string(),
    requestId: z.string(),
    saved: z.array(z.object({ draftId: z.string(), text: z.string() })),
    refused: z.object({ reason: z.enum(['empty', 'no-room', 'image', 'reported']), file: z.string() }).nullable(),
  }),
  z.object({
    kind: z.literal('open-session'),
    ownerId: z.string(),
    requestId: z.string(),
    sessionId: z.string(),
    messageId: z.string().optional(),
    placement: z.enum(OPEN_SESSION_PLACEMENTS).optional(),
  }),
  z.object({
    kind: z.literal('session-opened'),
    ownerId: z.string(),
    requestId: z.string(),
    error: z.object({ code: z.string(), message: z.string() }).nullable(),
  }),
]);

export type ContextWindowMessage = z.infer<typeof contextWindowMessageSchema>;
export type GuestSurfaceOpenRequest = Extract<ContextWindowMessage, { kind: 'guest-open-surface' }>;

export const openContextWindowChannel = (): BroadcastChannel | null => (
  'BroadcastChannel' in globalThis ? new BroadcastChannel(CONTEXT_WINDOW_CHANNEL) : null
);
