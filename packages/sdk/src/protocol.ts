import { z } from 'zod';
import { guestSessionContextSchema, guestSessionTokenTotalsSchema, guestSessionWorktreeSchema, guestStorageRequestSchema, guestStorageResultSchema, guestWorkspaceQuerySchema, guestWorkspaceSnapshotSchema, guestProjectIconSchema } from './workspace-schemas.ts';
import { guestStatusControlEventSchema, guestStatusControlsSchema } from './status-control-schemas.ts';
import { GUEST_STATUS_SUMMARY_MAX } from './status-summary.ts';
import { guestPopoverClosedEventSchema, guestPopoverDataSchema, guestPopoverRequestSchema } from './popover-schemas.ts';
import { GUEST_COMMIT_SHA, GUEST_WALKTHROUGH_BASE_MAX } from './navigation.ts';
import { serviceBytesResultPayloadSchema, serviceRequestPayloadSchema } from './service-bytes-schemas.ts';
import { guestOpenSessionPayloadSchema, guestOpenSurfacePayloadSchema } from './navigation-schemas.ts';
import { deviceContextSchema, hostFeaturesSchema } from './ready-schemas.ts';
import { GUEST_MICROPHONE_END_REASONS, GUEST_MICROPHONE_FRAME_MAX, GUEST_MICROPHONE_SAMPLE_RATE_MAX, GUEST_MICROPHONE_SAMPLE_RATE_MIN } from './microphone.ts';
import { pickModelRequestSchema, pickModelResultSchema } from './model-picker-schemas.ts';
import { GUEST_NOTIFY_BODY_MAX, GUEST_NOTIFY_TAG_MAX, GUEST_NOTIFY_TITLE_MAX } from './notify.ts';
import {
  openCodePluginOptionsResultSchema,
  openCodePluginOptionsSetPayloadSchema,
  openCodePluginOptionsSnapshotSchema,
} from './opencode-plugin-schemas.ts';
import { GUEST_SHELL_END_STATUSES, GUEST_SHELL_ID_MAX, GUEST_SHELLS_MAX, GUEST_SHELL_OUTPUT_TAIL_MAX } from './shells.ts';
import { guestKnowledgeMessages, hostKnowledgeMessage, knowledgeResults } from './knowledge-schemas.ts';
import { guestWorkflowMessages, hostWorkflowRunsMessage, workflowRunsSnapshot } from './workflows-schemas.ts';
import { guestTrackerRequestSchema, guestTrackerResultSchema } from './tracker-reads-schemas.ts';
import { attachPayloadSchema, guestActionItemSchema, guestItemSchema } from './item-schemas.ts';

import { envelope } from './wire-schemas.ts';
import {
  SERVICE_STATUS_VALUES,
  GUEST_ACCOUNT_MAX,
  GUEST_BADGE_MAX,
  GUEST_FRAME_HEIGHT_MAX,
  GUEST_RESOLVE_ERROR_MAX,
  GUEST_ATTACH_URL_MAX,
  GUEST_CLIPBOARD_TEXT_MAX,
  GUEST_COMPOSE_TEXT_MAX,
  GUEST_FILE_CONTENT_MAX,
  GUEST_FILE_ENTRY_KINDS,
  GUEST_FILE_LIST_MAX,
  GUEST_GENERATE_OUTPUT_TOKENS_MAX,
  GUEST_GENERATE_PROMPT_MAX,
  GUEST_GENERATE_SYSTEM_MAX,
  GUEST_GENERATE_TEXT_MAX,
  GUEST_FILE_PATH_MAX,
  GUEST_FILE_STAT_KINDS,
  GUEST_REQUEST_BODY_MAX,
  GUEST_REQUEST_PATH_MAX,
  GUEST_REQUEST_RESPONSE_MAX,
  GUEST_SESSION_AGENT_MAX,
  GUEST_SESSION_MODEL_MAX,
  GUEST_SETTING_VALUE_MAX,
  GUEST_TOAST_MAX,
  SESSION_LIFECYCLE_PHASES,
  SETTING_KEY,
  START_SESSION_SENT,
  isGuestFilePath,
  isGuestRequestPath,
  resolveHostRequestErrorCode,
  HOST_REQUEST_ERROR_CODES,
  type GuestMessage,
  type HostMessage,
  type HostResultMessage,
  type HostResultPayload,
  GUEST_BLOCK_ANSWER_MAX,
  GUEST_TOOL_CALL_STATUSES,
  GUEST_TOOL_PAYLOAD_MAX,
} from './contract.ts';
import { GUEST_FILE_EDITOR_CONTENT_MAX, GUEST_FILE_EDITOR_VERSION_MAX } from './file-editor.ts';
import { GUEST_PAGE_DIRTY_REASON_MAX } from './page-dirty.ts';

// external: https://html.spec.whatwg.org/multipage/structured-data.html#structured-deserialize Typed arrays are reconstructed in the receiving realm, so instanceof accepts postMessage bytes.
const fileBytesSchema = z.instanceof(Uint8Array).refine((bytes) => bytes.byteLength <= GUEST_FILE_EDITOR_CONTENT_MAX);
const fileTextSchema = z.string().max(GUEST_FILE_EDITOR_CONTENT_MAX);

const themeTokensSchema = z.object({
  background: z.string().min(1),
  elevated: z.string().min(1),
  foreground: z.string().min(1),
  muted: z.string().min(1),
  subtle: z.string().min(1),
  border: z.string().min(1),
  hover: z.string().min(1),
  selection: z.string().min(1),
  focus: z.string().min(1),
  primary: z.string().min(1),
  mutedSurface: z.string().min(1),
  elevatedForeground: z.string().min(1),
  active: z.string().min(1),
  selectionForeground: z.string().min(1),
  primaryForeground: z.string().min(1),
  primaryText: z.string().min(1),
  successText: z.string().min(1),
  warningText: z.string().min(1),
  errorText: z.string().min(1),
  infoText: z.string().min(1),
  success: z.string().min(1),
  warning: z.string().min(1),
  error: z.string().min(1),
  info: z.string().min(1),
  font: z.string().min(1),
  fontSize: z.string().min(1).optional(),
  mono: z.string().min(1),
  radius: z.string().min(1),
  syntaxKeyword: z.string().min(1).optional(),
  syntaxString: z.string().min(1).optional(),
  syntaxNumber: z.string().min(1).optional(),
  syntaxFunction: z.string().min(1).optional(),
  syntaxType: z.string().min(1).optional(),
  syntaxComment: z.string().min(1).optional(),
  syntaxVariable: z.string().min(1).optional(),
  syntaxOperator: z.string().min(1).optional(),
});

const sessionSnapshotSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  busy: z.boolean().optional().default(false),
  model: z.string().min(1).max(GUEST_SESSION_MODEL_MAX).optional(),
  agent: z.string().min(1).max(GUEST_SESSION_AGENT_MAX).optional(),
  context: guestSessionContextSchema.nullable().optional(),
  tokens: guestSessionTokenTotalsSchema.nullable().optional(),
}).nullable();

const guestConnectionSchema = z.object({
  connected: z.boolean(),
  account: z.string().max(GUEST_ACCOUNT_MAX),
});

const guestSettingsSchema = z.record(
  z.string().regex(SETTING_KEY),
  z.string().max(GUEST_SETTING_VALUE_MAX),
);

const requestResultPayloadSchema = z.object({
  status: z.number().int().min(100).max(599),
  body: z.string().max(GUEST_REQUEST_RESPONSE_MAX),
});

const resultWorktree = z.object({ directory: z.string(), name: z.string(), branch: z.string(), status: z.enum(['ready', 'pending', 'invalid', 'missing']) });
const startSessionResultPayloadSchema = z.union([z.object({
  sessionId: z.string().min(1),
  sent: z.enum(START_SESSION_SENT),
  directory: z.string().optional(), worktree: resultWorktree.optional(), linked: z.boolean().optional(),
}), z.object({ sessionId: z.null(), sent: z.literal('skipped'), directory: z.string(), worktree: resultWorktree, failure: z.enum(['bootstrap-failed', 'session-create-failed']) })]);

const promptResultPayloadSchema = z.object({
  sent: z.enum(START_SESSION_SENT),
});

const serviceStatusResultPayloadSchema = z.object({
  status: z.enum(SERVICE_STATUS_VALUES),
});

const fileReadResultPayloadSchema = z.object({
  content: z.string().max(GUEST_FILE_CONTENT_MAX),
});

const fileWriteResultPayloadSchema = z.object({
  written: z.literal(true),
});

const fileListResultPayloadSchema = z.object({
  entries: z.array(z.object({
    name: z.string().min(1),
    kind: z.enum(GUEST_FILE_ENTRY_KINDS),
  })).max(GUEST_FILE_LIST_MAX),
});

const fileStatResultPayloadSchema = z.object({
  kind: z.enum(GUEST_FILE_STAT_KINDS),
  size: z.number().int().min(0),
  mtime: z.number().int().min(0),
});

const generateResultPayloadSchema = z.object({
  text: z.string().max(GUEST_GENERATE_TEXT_MAX),
});

const generateRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(GUEST_GENERATE_PROMPT_MAX),
  system: z.string().trim().min(1).max(GUEST_GENERATE_SYSTEM_MAX).optional(),
  maxOutputTokens: z.number().int().min(1).max(GUEST_GENERATE_OUTPUT_TOKENS_MAX).optional(),
});

const lateGenerateResultSchema = z.discriminatedUnion('ok', [
  z.object({ request: generateRequestSchema, ok: z.literal(true), result: generateResultPayloadSchema }),
  z.object({ request: generateRequestSchema, ok: z.literal(false), code: z.enum(HOST_REQUEST_ERROR_CODES), error: z.string().min(1) }),
]);

const shellOutputResultPayloadSchema = z.object({
  output: z.string(),
  cursor: z.number(),
  skipped: z.boolean(),
});

const shellStopResultPayloadSchema = z.object({
  stopped: z.literal(true),
});

const microphoneOpenResultPayloadSchema = z.object({
  opened: z.literal(true),
});

export const guestNotifyRequestSchema = z.object({
  title: z.string().trim().min(1).max(GUEST_NOTIFY_TITLE_MAX),
  body: z.string().trim().min(1).max(GUEST_NOTIFY_BODY_MAX).optional(),
  tag: z.string().trim().min(1).max(GUEST_NOTIFY_TAG_MAX).optional(),
  showWhenFocused: z.boolean().optional(),
}).strict();

export const guestNotifyResultSchema = z.discriminatedUnion('delivered', [
  z.object({ delivered: z.literal(true) }).strict(),
  z.object({ delivered: z.literal(false), reason: z.literal('extension-disabled') }).strict(),
]);

const hostResultPayloadSchema = z.union([
  pickModelResultSchema, openCodePluginOptionsResultSchema, guestStorageResultSchema,
  guestWorkspaceSnapshotSchema, guestProjectIconSchema, ...knowledgeResults, workflowRunsSnapshot,
  shellOutputResultPayloadSchema,
  shellStopResultPayloadSchema,
  startSessionResultPayloadSchema,
  requestResultPayloadSchema,
  serviceBytesResultPayloadSchema,
  promptResultPayloadSchema,
  serviceStatusResultPayloadSchema,
  fileReadResultPayloadSchema,
  fileWriteResultPayloadSchema,
  fileListResultPayloadSchema,
  fileStatResultPayloadSchema,
  generateResultPayloadSchema,
  microphoneOpenResultPayloadSchema,
  guestTrackerResultSchema,
  guestNotifyResultSchema,
]);

const linkTargetSchema = z.string().min(1).max(1024).optional();

export const guestToolCallSchema = z.object({
  callId: z.string().min(1),
  tool: z.string().min(1),
  status: z.enum(GUEST_TOOL_CALL_STATUSES),
  input: z.json().nullable(),
  output: z.string().nullable(),
  metadata: z.json().nullable(),
  error: z.string().nullable(),
}).strict().refine((value) => {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength <= GUEST_TOOL_PAYLOAD_MAX;
  } catch {
    return false;
  }
});

const readyPayloadSchema = z.object({
  theme: z.object({
    mode: z.enum(['light', 'dark']),
    tokens: themeTokensSchema,
  }),
  locale: z.string().min(1),
  directory: z.string().nullable(),
  session: sessionSnapshotSchema,
  surface: z.enum(['panel', 'dialog', 'page', 'background', 'status', 'file', 'popover', 'block', 'tool']),
  connection: guestConnectionSchema,
  settings: guestSettingsSchema,
  item: guestItemSchema.nullable(),
  block: z.object({ name: z.string().min(1), args: z.record(z.string(), z.string()), answered: z.string().nullable(), placement: z.literal('popover').optional() }).optional(),
  tool: guestToolCallSchema.optional(),
  popover: z.object({ id: z.string().min(1).max(80), data: guestPopoverDataSchema }).strict().optional(),
  features: hostFeaturesSchema.optional(),
  device: deviceContextSchema.optional(),
  statusScope: z.number().int().positive().optional(),
});

const hostResultSchema = z.object({
  ...envelope,
  type: z.literal('result'),
  id: z.string().min(1),
  ok: z.boolean(),
  error: z.string().min(1).optional(),
  code: z.string().min(1).optional(),
  payload: hostResultPayloadSchema.optional(),
}).transform((message, ctx) => {
  if (message.ok) {
    const result: Extract<HostResultMessage, { ok: true }> = {
      channel: message.channel,
      v: message.v,
      type: 'result',
      id: message.id,
      ok: true,
    };
    if (message.payload) result.payload = message.payload;
    return result;
  }
  if (!message.error) {
    ctx.addIssue({ code: 'custom', message: 'Failed result needs an error string.' });
    return z.NEVER;
  }
  return {
    channel: message.channel,
    v: message.v,
    type: 'result' as const,
    id: message.id,
    ok: false as const,
    error: message.error,
    code: resolveHostRequestErrorCode(message.code),
  };
});

const guestRunningShellSchema = z.object({
  id: z.string().min(1).max(GUEST_SHELL_ID_MAX),
  sessionID: z.string().min(1).max(1024),
  command: z.string(),
  startedAt: z.number().nonnegative(),
  background: z.boolean(),
}).strict();
const guestEndedShellSchema = guestRunningShellSchema.extend({
  status: z.enum(GUEST_SHELL_END_STATUSES),
  exit: z.number().int().optional(),
  endedAt: z.number().nonnegative(),
}).strict();
const guestShellsScopeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('session'), sessionId: z.string().min(1).max(1024) }).strict(),
  z.object({ kind: z.literal('project'), projectId: z.string().min(1).max(1024) }).strict(),
  z.object({ kind: z.literal('global') }).strict(),
]);
const guestRunningShellsSnapshotSchema = z.object({
  kind: z.literal('shells'),
  scope: guestShellsScopeSchema,
  shells: z.array(guestRunningShellSchema).max(GUEST_SHELLS_MAX),
  ended: z.array(guestEndedShellSchema).max(GUEST_SHELLS_MAX),
}).strict();

export const hostMessageSchema = z.union([
  z.object({ ...envelope, type: z.literal('workspace'), payload: z.object({ subscriptionId: z.string().min(1).max(128), snapshot: guestWorkspaceSnapshotSchema }) }),
  z.object({
    ...envelope,
    type: z.literal('shells'),
    payload: z.object({ subscriptionId: z.string().min(1).max(128), snapshot: guestRunningShellsSnapshotSchema }),
  }),
  hostKnowledgeMessage, hostWorkflowRunsMessage,
  z.object({
    ...envelope,
    type: z.literal('ready'),
    payload: readyPayloadSchema,
  }),
  z.object({
    ...envelope,
    type: z.literal('directory'),
    payload: z.object({
      directory: z.string().nullable(),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('session'),
    payload: z.object({
      session: sessionSnapshotSchema,
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('connection'),
    payload: z.object({
      connection: guestConnectionSchema,
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('settings'),
    payload: z.object({
      settings: guestSettingsSchema,
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('opencode-plugin-options'),
    payload: openCodePluginOptionsSnapshotSchema,
  }),
  z.object({
    ...envelope,
    type: z.literal('session-lifecycle'),
    payload: z.object({
      sessionId: z.string().min(1),
      phase: z.enum(SESSION_LIFECYCLE_PHASES),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('item'),
    payload: z.object({
      item: guestItemSchema.nullable(),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('service-event'),
    payload: z.object({ topic: z.string().min(1), data: z.json() }),
  }),
  z.object({
    ...envelope,
    type: z.literal('status-control-event'),
    payload: guestStatusControlEventSchema,
  }),
  z.object({ ...envelope, type: z.literal('popover-closed'), payload: guestPopoverClosedEventSchema }),
  z.object({
    ...envelope,
    type: z.literal('resolve'),
    id: z.string().min(1),
    payload: z.object({
      command: z.string().min(1),
      args: z.string(),
    }),
  }),
  hostResultSchema,
  z.object({
    ...envelope,
    type: z.literal('action'),
    id: z.string().min(1),
    payload: guestActionItemSchema,
  }),
  z.object({
    ...envelope,
    type: z.literal('file-open'),
    payload: z.union([
      z.object({
        path: z.string().min(1).max(4096),
        name: z.string().min(1).max(1024),
        readOnly: z.boolean(),
        encoding: z.literal('text'),
        content: fileTextSchema,
      }),
      z.object({
        path: z.string().min(1).max(4096),
        name: z.string().min(1).max(1024),
        readOnly: z.boolean(),
        encoding: z.literal('binary'),
        bytes: fileBytesSchema,
      }),
    ]),
  }),
  z.object({
    ...envelope,
    type: z.literal('file-snapshot'),
    id: z.string().min(1),
    payload: z.object({ purpose: z.enum(['save', 'handoff']) }),
  }),
  z.object({
    ...envelope,
    type: z.literal('file-saved'),
    payload: z.object({ version: z.string().max(GUEST_FILE_EDITOR_VERSION_MAX) }),
  }),
  z.object({ ...envelope, type: z.literal('generate-late'), payload: lateGenerateResultSchema }),
  z.object({
    ...envelope,
    type: z.literal('microphone-audio'),
    payload: z.object({ samples: z.instanceof(Float32Array).refine((samples) => samples.length <= GUEST_MICROPHONE_FRAME_MAX) }),
  }),
  z.object({ ...envelope, type: z.literal('microphone-ended'), payload: z.object({ reason: z.enum(GUEST_MICROPHONE_END_REASONS) }) }),
]);

const filePathSchema = z.string().min(1).max(GUEST_FILE_PATH_MAX).refine(isGuestFilePath);

export const guestMessageSchema = z.discriminatedUnion('type', [
  z.object({
    ...envelope,
    type: z.literal('action-result'),
    id: z.string().min(1),
    payload: z.discriminatedUnion('ok', [
      z.object({ ok: z.literal(true) }),
      z.object({ ok: z.literal(false), error: z.string().trim().min(1).max(GUEST_RESOLVE_ERROR_MAX) }),
    ]),
  }),
  z.object({ ...envelope, type: z.literal('workspace-read'), id: z.string().min(1), payload: guestWorkspaceQuerySchema }),
  z.object({ ...envelope, type: z.literal('workspace-subscribe'), id: z.string().min(1), payload: z.object({ subscriptionId: z.string().min(1).max(128), query: guestWorkspaceQuerySchema }) }),
  z.object({ ...envelope, type: z.literal('workspace-unsubscribe'), id: z.string().min(1), payload: z.object({ subscriptionId: z.string().min(1).max(128) }) }),
  z.object({ ...envelope, type: z.literal('shells-subscribe'), id: z.string().min(1), payload: z.object({ subscriptionId: z.string().min(1).max(128), scope: guestShellsScopeSchema }).strict() }),
  z.object({ ...envelope, type: z.literal('shells-unsubscribe'), id: z.string().min(1), payload: z.object({ subscriptionId: z.string().min(1).max(128) }).strict() }),
  ...guestKnowledgeMessages,
  ...guestWorkflowMessages,
  z.object({ ...envelope, type: z.literal('shell-output'), id: z.string().min(1), payload: z.object({ shellId: z.string().min(1).max(GUEST_SHELL_ID_MAX), cursor: z.number().int().nonnegative().optional(), tailBytes: z.number().int().positive().max(GUEST_SHELL_OUTPUT_TAIL_MAX).optional() }).strict() }),
  z.object({ ...envelope, type: z.literal('shell-stop'), id: z.string().min(1), payload: z.object({ shellId: z.string().min(1).max(GUEST_SHELL_ID_MAX) }).strict() }),
  z.object({ ...envelope, type: z.literal('storage'), id: z.string().min(1), payload: guestStorageRequestSchema }),
  z.object({
    ...envelope,
    type: z.literal('status-controls'),
    id: z.string().min(1),
    payload: z.object({ controls: guestStatusControlsSchema }).strict(),
  }),
  z.object({
    ...envelope,
    type: z.literal('status-summary'),
    id: z.string().min(1),
    payload: z.object({ summary: z.string().trim().min(1).max(GUEST_STATUS_SUMMARY_MAX).nullable(), scope: z.number().int().positive() }).strict(),
  }),
  z.object({ ...envelope, type: z.literal('popover-open'), id: z.string().min(1), payload: guestPopoverRequestSchema }),
  z.object({ ...envelope, type: z.literal('popover-close'), id: z.string().min(1), payload: z.object({ id: z.string().min(1).max(80), reason: z.enum(['closed', 'escape']).optional() }).strict() }),
  z.object({ ...envelope, type: z.literal('popover-anchor'), id: z.string().min(1), payload: z.object({ id: z.string().min(1).max(80), active: z.boolean() }).strict() }),
  z.object({ ...envelope, type: z.literal('open-session'), id: z.string().min(1), payload: guestOpenSessionPayloadSchema }),
  z.object({ ...envelope, type: z.literal('project-icon'), id: z.string().min(1), payload: z.object({ projectId: z.string().min(1).max(1024) }) }),
  z.object({ ...envelope, type: z.literal('tracker'), id: z.string().min(1), payload: guestTrackerRequestSchema }),
  z.object({
    ...envelope,
    type: z.literal('hello'),
  }),
  z.object({
    ...envelope,
    type: z.literal('toast'),
    id: z.string().min(1),
    payload: z.object({
      kind: z.enum(['info', 'success', 'error']),
      message: z.string().trim().min(1).max(GUEST_TOAST_MAX),
      copy: z.union([z.boolean(), z.object({ text: z.string().min(1).max(GUEST_CLIPBOARD_TEXT_MAX) })]).optional(),
      dismiss: z.boolean().optional(),
      persistent: z.boolean().optional(),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('open-url'),
    id: z.string().min(1),
    payload: z.object({
      url: z.string().trim().min(1).max(GUEST_ATTACH_URL_MAX),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('block-answer'),
    id: z.string().min(1),
    payload: z.object({ text: z.string().trim().min(1).max(GUEST_BLOCK_ANSWER_MAX) }),
  }),
  z.object({
    ...envelope,
    type: z.literal('open-surface'),
    id: z.string().min(1),
    payload: guestOpenSurfacePayloadSchema(guestItemSchema),
  }),
  z.object({
    ...envelope,
    type: z.literal('clipboard-write'),
    id: z.string().min(1),
    payload: z.object({
      text: z.string().min(1).max(GUEST_CLIPBOARD_TEXT_MAX),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('compose'),
    id: z.string().min(1),
    payload: z.object({
      text: z.string().trim().min(1).max(GUEST_COMPOSE_TEXT_MAX),
      mode: z.enum(['replace', 'append']).optional(),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('attach'),
    id: z.string().min(1),
    payload: attachPayloadSchema,
  }),
  z.object({
    ...envelope,
    type: z.literal('start-session'),
    id: z.string().min(1),
    payload: attachPayloadSchema.extend({
      worktree: guestSessionWorktreeSchema.optional(),
      projectId: z.string().trim().min(1).max(1024).optional(),
      navigation: z.enum(['preserve', 'open']).optional(),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('prompt'),
    id: z.string().min(1),
    payload: z.object({
      text: z.string().trim().min(1).max(GUEST_COMPOSE_TEXT_MAX),
      send: z.boolean().optional(),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('session-link'),
    id: z.string().min(1),
    payload: attachPayloadSchema.extend({ sessionId: linkTargetSchema }),
  }),
  z.object({ ...envelope, type: z.literal('session-unlink'), id: z.string().min(1), payload: z.object({ url: z.string().trim().min(1).max(GUEST_ATTACH_URL_MAX), sessionId: linkTargetSchema }) }),
  z.object({
    ...envelope,
    type: z.literal('close'),
    id: z.string().min(1),
  }),
  z.object({
    ...envelope,
    type: z.literal('oauth-start'),
    id: z.string().min(1),
  }),
  z.object({
    ...envelope,
    type: z.literal('oauth-disconnect'),
    id: z.string().min(1),
  }),
  z.object({
    ...envelope,
    type: z.literal('request'),
    id: z.string().min(1),
    payload: z.object({
      method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
      path: z.string().trim().min(1).max(GUEST_REQUEST_PATH_MAX).refine(isGuestRequestPath),
      query: z.record(z.string().min(1).max(128), z.string().max(2_000)).optional(),
      body: z.string().max(GUEST_REQUEST_BODY_MAX).optional(),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('service-request'),
    id: z.string().min(1),
    payload: serviceRequestPayloadSchema,
  }),
  z.object({
    ...envelope,
    type: z.literal('service-status'),
    id: z.string().min(1),
  }),
  z.object({
    ...envelope,
    type: z.literal('file-read'),
    id: z.string().min(1),
    payload: z.object({ path: filePathSchema }),
  }),
  z.object({
    ...envelope,
    type: z.literal('file-write'),
    id: z.string().min(1),
    payload: z.object({
      path: filePathSchema,
      content: z.string().max(GUEST_FILE_CONTENT_MAX),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('file-list'),
    id: z.string().min(1),
    payload: z.object({ path: filePathSchema }),
  }),
  z.object({
    ...envelope,
    type: z.literal('file-stat'),
    id: z.string().min(1),
    payload: z.object({ path: filePathSchema }),
  }),
  z.object({
    ...envelope,
    type: z.literal('generate'),
    id: z.string().min(1),
    payload: generateRequestSchema,
  }),
  z.object({
    ...envelope,
    type: z.literal('badge'),
    id: z.string().min(1),
    payload: z.object({
      count: z.number().int().min(0).max(GUEST_BADGE_MAX).nullable(),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('open-commit'),
    id: z.string().min(1),
    payload: z.object({
      sha: z.string().regex(GUEST_COMMIT_SHA),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('open-walkthrough'),
    id: z.string().min(1),
    payload: z.object({
      base: z.string().trim().min(1).max(GUEST_WALKTHROUGH_BASE_MAX),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('resize'),
    id: z.string().min(1),
    payload: z.object({
      height: z.number().int().min(0).max(GUEST_FRAME_HEIGHT_MAX),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('resolve-result'),
    id: z.string().min(1),
    payload: z.union([
      z.object({ item: attachPayloadSchema.nullable() }),
      z.object({ error: z.string().trim().min(1).max(GUEST_RESOLVE_ERROR_MAX) }),
    ]),
  }),
  z.object({
    ...envelope,
    type: z.literal('file-snapshot-result'),
    id: z.string().min(1),
    payload: z.union([
      z.object({
        snapshot: z.union([
          z.object({ content: fileTextSchema, version: z.string().max(GUEST_FILE_EDITOR_VERSION_MAX) }),
          z.object({ bytes: fileBytesSchema, version: z.string().max(GUEST_FILE_EDITOR_VERSION_MAX) }),
        ]),
      }),
      z.object({ error: z.string().trim().min(1).max(GUEST_RESOLVE_ERROR_MAX) }),
    ]),
  }),
  z.object({
    ...envelope,
    type: z.literal('file-change'),
    payload: z.object({ dirty: z.boolean(), edited: z.boolean() }),
  }),
  z.object({ ...envelope, type: z.literal('file-save') }),
  z.object({ ...envelope, type: z.literal('file-unsupported') }),
  z.object({
    ...envelope,
    type: z.literal('page-dirty'),
    payload: z.object({
      dirty: z.boolean(),
      reason: z.string().trim().min(1).max(GUEST_PAGE_DIRTY_REASON_MAX).optional(),
    }).strict(),
  }),
  z.object({ ...envelope, type: z.literal('generate-late-listen') }),
  z.object({
    ...envelope,
    type: z.literal('microphone-open'),
    id: z.string().min(1),
    payload: z.object({ sampleRate: z.number().int().min(GUEST_MICROPHONE_SAMPLE_RATE_MIN).max(GUEST_MICROPHONE_SAMPLE_RATE_MAX) }).strict(),
  }),
  z.object({ ...envelope, type: z.literal('microphone-close'), id: z.string().min(1) }),
  z.object({ ...envelope, type: z.literal('pick-model'), id: z.string().min(1), payload: pickModelRequestSchema }),
  z.object({ ...envelope, type: z.literal('notify'), id: z.string().min(1), payload: guestNotifyRequestSchema }),
  z.object({ ...envelope, type: z.literal('opencode-plugin-options-get'), id: z.string().min(1) }),
  z.object({ ...envelope, type: z.literal('opencode-plugin-options-set'), id: z.string().min(1), payload: openCodePluginOptionsSetPayloadSchema }),
]);

export const guestTrackerEnvelopeSchema = z.object({
  ...envelope,
  type: z.literal('tracker'),
  id: z.string().min(1),
});

type ParsedHostMessage = z.infer<typeof hostMessageSchema>;
type ParsedGuestMessage = z.infer<typeof guestMessageSchema>;
type HostWire = z.input<typeof hostMessageSchema>;
type GuestWire = z.input<typeof guestMessageSchema>;


type HostMessageWithResultPayloads = HostMessage extends infer Message
  ? Message extends { type: 'result'; ok: true }
    ? Omit<Message, 'payload'> | (Omit<Message, 'payload'> & { payload: HostResultPayload })
    : Message
  : never;

const assertHostParsed: (value: ParsedHostMessage) => HostMessage = (value) => value;
const assertHostContract: (value: HostMessageWithResultPayloads) => ParsedHostMessage = (value) => value;
const assertGuestParsed: (value: ParsedGuestMessage) => GuestMessage = (value) => value;
const assertGuestContract: (value: GuestMessage) => ParsedGuestMessage = (value) => value;
void assertHostParsed; void assertHostContract; void assertGuestParsed; void assertGuestContract;

export const parseHostMessage = (document: HostWire): HostMessage | null => {
  const parsed = hostMessageSchema.safeParse(document);
  return parsed.success ? parsed.data : null;
};

export const parseGuestMessage = (document: GuestWire): GuestMessage | null => {
  const parsed = guestMessageSchema.safeParse(document);
  return parsed.success ? parsed.data : null;
};
