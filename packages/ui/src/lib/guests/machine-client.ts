import { guestFramePolicy, resolveHostRequestErrorCode, type GuestServiceRequest, type GuestStorageRequest, type GuestStorageResult, type HostRequestErrorCode, type ServiceStatus } from '@openchamber/sdk';
import { guestMessageSchema, guestStorageResultSchema } from '@openchamber/sdk/schemas';
import { z } from 'zod';

import { useI18nStore } from '@/lib/i18n';
import { inlineRelayHtmlDocument } from '@/lib/relay/inline-document';
import { runtimeFetch } from '@/lib/runtime-fetch';

import { readKeptGuestDocument } from './frame-url.ts';
import { parseGuestCatalogJson } from './parse.ts';
import type { InstalledGuest } from './types.ts';

const DOCUMENT_ORIGIN = 'https://extension.invalid';

const MACHINE_FRAME_POLICY = guestFramePolicy(null)
  .replaceAll("'self' ", '')
  .replace(/frame-src [^;]*/, "frame-src 'none'");

const PAGE_POLICY = `<meta http-equiv="Content-Security-Policy" content="${MACHINE_FRAME_POLICY}">`;

const attributeText = (value: string): string => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

export const MACHINE_FRAME_CLICKED = 'clicked?';

// external: https://www.w3.org/TR/CSP3/#directive-frame-src A page's own policy does not stop it from navigating its frame; the policy of the document around the frame does.
export const machineFrameDocument = (page: string): string => `<!doctype html><html><head>${PAGE_POLICY}<meta name="color-scheme" content="light dark">`
  + '<style>html,body,iframe{display:block;width:100%;height:100%;margin:0;border:0;overflow:hidden}</style></head>'
  + `<body><iframe sandbox="allow-scripts" srcdoc="${attributeText(`<!doctype html>${PAGE_POLICY}${page}`)}"></iframe>`
  + '<script>addEventListener("message",(event)=>{const page=document.querySelector("iframe").contentWindow,clicked=navigator.userActivation?.isActive===true;'
  + `if(event.source===page)parent.postMessage({message:event.data,clicked},"*");else if(event.source===parent&&event.data==="${MACHINE_FRAME_CLICKED}")parent.postMessage({clicked},"*");`
  + 'else if(event.source===parent)page.postMessage(event.data,"*",event.ports);});</script></body></html>';

export const machineFrameMessageSchema = z.object({ message: guestMessageSchema, clicked: z.boolean() });
export const machineFrameClickedSchema = z.strictObject({ clicked: z.boolean() });

const route = (nodeId: string): string => `/api/openchamber/nodes/${nodeId}/guests`;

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

type MachineCall =
  | { call: 'service'; payload: GuestServiceRequest }
  | { call: 'storage'; payload: GuestStorageRequest }
  | { call: 'service-status' };

type MachineAnswer<Result> = { ok: true; result: Result } | { ok: false; code: HostRequestErrorCode; message: string };

const failureSchema = z.object({ error: z.string().min(1), message: z.string().min(1).optional() });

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

export const machineGuestStorage = (nodeId: string, guestId: string, payload: GuestStorageRequest): Promise<MachineAnswer<GuestStorageResult>> =>
  callMachineGuest(nodeId, guestId, { call: 'storage', payload }, guestStorageResultSchema);
