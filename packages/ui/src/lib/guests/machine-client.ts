import { guestFramePolicy, HostRequestError, isStartSessionResult, resolveHostRequestErrorCode, type GuestMessage, type GuestServiceRequest, type GuestStorageRequest, type GuestStorageResult, type HostRequestErrorCode, type JsonValue, type ServiceStatus } from '@openchamber/sdk';
import { guestInlineWidgetSchema, guestMessageSchema, guestStorageResultSchema, parseHostMessage } from '@openchamber/sdk/schemas';
import { z } from 'zod';

import { useI18nStore } from '@/lib/i18n';
import { inlineRelayHtmlDocument } from '@/lib/relay/inline-document';
import { runtimeFetch } from '@/lib/runtime-fetch';

import { readKeptGuestDocument } from './frame-url.ts';
import { marksOfMachine, parseGuestMarksJson, type GuestMarkEntry } from './marks.ts';
import { parseGuestCatalogJson } from './parse.ts';
import type { GuestInstallation, InstalledGuest } from './types.ts';

const DOCUMENT_ORIGIN = 'https://extension.invalid';

const MACHINE_FRAME_POLICY = guestFramePolicy(null)
  .replaceAll("'self' ", '')
  .replace(/frame-src [^;]*/, "frame-src 'none'");

const PAGE_POLICY = `<meta http-equiv="Content-Security-Policy" content="${MACHINE_FRAME_POLICY}">`;

const attributeText = (value: string): string => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

export const MACHINE_FRAME_PRESS_CHECK = 'press-check';
const PRESS_SETTLE_MS = 32;

const PAGE_PRESS_TRACKER = `<script>(() => {
  const { port1, port2 } = new MessageChannel();
  const send = port1.postMessage.bind(port1);
  const timeStamp = Object.getOwnPropertyDescriptor(Event.prototype, "timeStamp").get;
  const eventTime = Function.call.bind(timeStamp);
  const origin = performance.timeOrigin;
  addEventListener("pointerdown", (event) => {
    if (event.isTrusted) send(origin + eventTime(event));
  }, true);
  parent.postMessage("press-port", "*", [port2]);
})();</script>`;

// external: https://www.w3.org/TR/CSP3/#directive-frame-src A page's own policy does not stop it from navigating its frame; the policy of the document around the frame does.
export const machineFrameDocument = (page: string): string => `<!doctype html><html><head>${PAGE_POLICY}<meta name="color-scheme" content="light dark">`
  + '<style>html,body,iframe{display:block;width:100%;height:100%;margin:0;border:0;overflow:hidden}</style>'
  + `<script>
  let pressAt = -Infinity;
  let pressPort;
  let cancelCheck;
  let matchPress;
  addEventListener("message", (event) => {
    const page = document.querySelector("iframe")?.contentWindow;
    if (!page) return;
    if (event.source === page) {
      if (event.data === "press-port" && event.ports.length === 1) {
        if (!pressPort) {
          pressPort = event.ports[0];
          pressPort.onmessage = ({ data }) => {
            pressAt = data;
            matchPress?.();
          };
        }
        return;
      }
      parent.postMessage({ message: event.data, clicked: navigator.userActivation?.isActive === true }, "*");
    } else if (event.source === parent && event.data?.type === "${MACHINE_FRAME_PRESS_CHECK}") {
      cancelCheck?.();
      const { requestId, since, until } = event.data;
      const matches = () => since <= pressAt && pressAt <= until;
      const answer = (pressed) => parent.postMessage({ requestId, pressed }, "*");
      if (matches()) {
        answer(true);
        return;
      }
      const timer = setTimeout(() => {
        cancelCheck();
        answer(false);
      }, ${PRESS_SETTLE_MS});
      cancelCheck = () => {
        clearTimeout(timer);
        cancelCheck = matchPress = undefined;
      };
      matchPress = () => {
        if (!matches()) return;
        cancelCheck();
        answer(true);
      };
    } else if (event.source === parent) {
      page.postMessage(event.data, "*", event.ports);
    }
  });
</script></head>`
  + `<body><iframe sandbox="allow-scripts" srcdoc="${attributeText(`<!doctype html>${PAGE_POLICY}${PAGE_PRESS_TRACKER}${page}`)}"></iframe></body></html>`;

export const machineFrameMessageSchema = z.object({ message: guestMessageSchema, clicked: z.boolean() });
export const machineFramePressReplySchema = z.strictObject({ requestId: z.number().int(), pressed: z.boolean() });

const route = (nodeId: string): string => `/api/openchamber/nodes/${nodeId}/guests`;

export const machineGuestChatPermissions = async (nodeId: string) => {
  const response = await runtimeFetch(`${route(nodeId)}/chat-permissions`);
  if (!response.ok) throw new Error('Chat permissions are unavailable.');
  return z.record(z.string(), z.object({ storageId: z.string().min(1), allowed: z.boolean() })).parse(await response.json());
};

export const setMachineGuestChatPermission = async (nodeId: string, guestId: string, decision: { storageId: string; allowed: boolean } | null): Promise<boolean> => (
  await runtimeFetch(`${route(nodeId)}/${guestId}/chat-permission`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(decision ?? { allowed: null }),
  })
).ok;

const pendingDecisions = new Map<string, Promise<boolean>>();

export const allowMachineGuestChat = async (
  nodeId: string, guestId: string, storageId: string | undefined, runtimeKey: string, current: () => boolean, ask: () => Promise<boolean | null>,
): Promise<boolean> => {
  if (!storageId) return false;
  const permissions = await machineGuestChatPermissions(nodeId);
  if (!current()) return false;
  if (permissions[guestId]?.storageId === storageId) return permissions[guestId].allowed;
  const key = JSON.stringify([runtimeKey, nodeId, guestId, storageId]);
  let decision = pendingDecisions.get(key);
  if (!decision) {
    decision = ask().then(async (choice) => choice !== null && current() && await setMachineGuestChatPermission(nodeId, guestId, { storageId, allowed: choice }) && choice)
      .finally(() => pendingDecisions.delete(key));
    pendingDecisions.set(key, decision);
  }
  return await decision && current();
};

type MachineFile = { path: string; icon?: true; logo?: 'light' | 'dark' };

const postJson = (path: string, body: MachineCall | MachineFile, signal?: AbortSignal): Promise<Response> => runtimeFetch(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
  signal,
});

export const fetchMachineGuests = async (nodeId: string): Promise<InstalledGuest[] | null> => {
  const response = await runtimeFetch(route(nodeId));
  return response.ok ? parseGuestCatalogJson(await response.text())?.guests ?? null : null;
};

export const fetchMachineGuestMarks = async (nodeId: string): Promise<GuestMarkEntry[] | null> => {
  const response = await runtimeFetch(`${route(nodeId)}/marks`);
  const marks = response.ok ? parseGuestMarksJson(await response.text()) : null;
  return marks && marksOfMachine(nodeId, marks);
};

const loadFile = async (nodeId: string, guestId: string, file: MachineFile, signal?: AbortSignal): Promise<Response> => {
  const response = await postJson(`${route(nodeId)}/${guestId}/file`, file, signal);
  if (!response.ok) return response;
  return new Response(response.body, { headers: { 'content-type': response.headers.get('x-openchamber-file-type') ?? 'application/octet-stream' } });
};

const loadDocument = async (nodeId: string, guestId: string, entry: string, signal: AbortSignal): Promise<string> => {
  const prefix = `/api/guests/${guestId}/`;
  const page = await inlineRelayHtmlDocument({
    origin: DOCUMENT_ORIGIN,
    prefix,
    entry,
    load: (path) => loadFile(nodeId, guestId, { path: decodeURIComponent(new URL(path, DOCUMENT_ORIGIN).pathname.slice(prefix.length)) }, signal),
    strictSubresources: true,
    signal,
  });
  return machineFrameDocument(page);
};

export const loadMachineGuestDocument = (nodeId: string, guestId: string, entry: string, signal: AbortSignal, keepAs?: string): Promise<string> => (
  keepAs
    ? readKeptGuestDocument(keepAs, (readSignal) => loadDocument(nodeId, guestId, entry, readSignal), signal)
    : loadDocument(nodeId, guestId, entry, signal)
);

export const loadMachineGuestIcon = async (nodeId: string, guestId: string, icon: string): Promise<string | undefined> => {
  const response = await loadFile(nodeId, guestId, { path: icon, icon: true }).catch(() => null);
  if (!response?.ok || response.headers.get('content-type') !== 'image/svg+xml') return undefined;
  return `data:image/svg+xml,${encodeURIComponent(await response.text())}`;
};

export const loadMachineGuestLogo = (nodeId: string, guestId: string, path: string, logo: 'light' | 'dark'): Promise<Response> => (
  loadFile(nodeId, guestId, { path, logo })
);

export const loadMachineGuestAsset = (nodeId: string, guestId: string, path: string): Promise<Response> => (
  loadFile(nodeId, guestId, { path })
);

type MachineCall =
  | { call: 'service'; payload: GuestServiceRequest }
  | { call: 'storage'; payload: GuestStorageRequest }
  | { call: 'service-status' }
  | { call: 'inline-widget-content'; payload: MachineInlineWidget }
  | { call: 'inline-widget-action'; payload: MachineInlineWidget & { path: string; body?: JsonValue } };

type MachineInlineWidget = { name: string; args: Record<string, string>; installation: GuestInstallation };

type MachineAnswer<Result> = { ok: true; result: Result } | { ok: false; code: HostRequestErrorCode; message: string };

const failureSchema = z.object({ error: z.string().min(1), message: z.string().min(1).optional() });

export const machineGuestChatRequest = async (nodeId: string, guestId: string, directory: string, message: Extract<GuestMessage, {type: 'generate' | 'start-session'}>) => {
  const response = await runtimeFetch(`${route(nodeId)}/${guestId}/${message.type}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(message.type === 'generate' ? message.payload : { directory, message }),
  });
  const value: unknown = await response.json();
  if (!response.ok) {
    const failure = failureSchema.safeParse(value).data;
    throw new HostRequestError(resolveHostRequestErrorCode(failure?.error), failure?.message ?? 'The machine refused the request.');
  }
  if (message.type === 'start-session') {
    const reply = parseHostMessage({ channel: message.channel, v: message.v, type: 'result', id: message.id, ok: true, payload: value });
    if (reply?.type === 'result' && reply.ok && isStartSessionResult(reply.payload)) return reply.payload;
  }
  if (message.type === 'generate') return z.object({ ok: z.literal(true), result: z.object({ text: z.string() }) }).parse(value).result;
  throw new HostRequestError('HOST_REJECTED', 'The machine sent an unreadable result.');
};

const callMachineGuest = async <Result>(nodeId: string, guestId: string, call: MachineCall, schema: z.ZodType<Result>): Promise<MachineAnswer<Result>> => {
  try {
    const response = await postJson(`${route(nodeId)}/${guestId}/call?${new URLSearchParams({ locale: useI18nStore.getState().locale })}`, call);
    const body: unknown = await response.json().catch(() => null);
    if (response.ok) {
      const result = schema.safeParse(body);
      return result.success ? { ok: true, result: result.data } : { ok: false, code: 'HOST_REJECTED', message: 'Request failed.' };
    }
    const failure = failureSchema.safeParse(body).data;
    return { ok: false, code: response.status === 503 ? 'HOST_UNAVAILABLE' : resolveHostRequestErrorCode(failure?.error), message: failure?.message ?? failure?.error ?? 'Request failed.' };
  } catch {
    return { ok: false, code: 'HOST_UNAVAILABLE', message: 'The machine could not be reached.' };
  }
};

const serviceResultSchema = z.object({ status: z.number().int().min(100).max(599), body: z.string() });
const serviceStatusSchema = z.object({ status: z.enum(['stopped', 'starting', 'ready', 'failed']) });

export const machineGuestService = (nodeId: string, guestId: string, payload: GuestServiceRequest) =>
  callMachineGuest(nodeId, guestId, { call: 'service', payload }, serviceResultSchema);

export const machineGuestServiceStatus = (nodeId: string, guestId: string): Promise<MachineAnswer<{ status: ServiceStatus }>> =>
  callMachineGuest(nodeId, guestId, { call: 'service-status' }, serviceStatusSchema);

export const machineInlineWidgetContent = (nodeId: string, guestId: string, payload: MachineInlineWidget) =>
  callMachineGuest(nodeId, guestId, { call: 'inline-widget-content', payload }, z.object({ widget: guestInlineWidgetSchema }));

export const machineInlineWidgetAction = (nodeId: string, guestId: string, payload: MachineInlineWidget & { path: string; body?: JsonValue }) =>
  callMachineGuest(nodeId, guestId, { call: 'inline-widget-action', payload }, z.object({ ok: z.literal(true) }));

export const machineGuestStorage = (nodeId: string, guestId: string, payload: GuestStorageRequest): Promise<MachineAnswer<GuestStorageResult>> =>
  callMachineGuest(nodeId, guestId, { call: 'storage', payload }, guestStorageResultSchema);
