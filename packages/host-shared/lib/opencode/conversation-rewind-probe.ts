import { z } from 'zod';

const ANSWER_WAIT_MS = 1_000;
const INFO_TIMEOUT_MS = 5_000;
const DOCUMENT_TIMEOUT_MS = 30_000;
const infoSchema = z.object({ version: z.string(), pid: z.number().optional() });
const documentSchema = z.object({ paths: z.record(z.string(), z.object({ post: z.unknown().optional() })) });
const REWIND_PATH = /^\/api\/session\/[^/]+\/revert\/conversation-only$/;

export interface ConversationRewindUpstream {
  baseUrl: string;
  headers: Record<string, string>;
}

const listsRewindRoute = async (response: Response) => {
  if (!response.ok) return false;
  const body = await response.text();
  try {
    const { paths } = documentSchema.parse(JSON.parse(body));
    return Object.entries(paths).some(([path, methods]) => REWIND_PATH.test(path) && methods.post !== undefined);
  } catch {
    return false;
  }
};

export const createConversationRewindProbe = (
  getUpstream: () => ConversationRewindUpstream | null, { fetchImpl = fetch, answerWaitMs = ANSWER_WAIT_MS } = {},
) => {
  let known: { process: string; supported: boolean } | null = null;
  const active = new Map<string, Promise<boolean | undefined>>();

  const read = async ({ baseUrl, headers }: ConversationRewindUpstream): Promise<boolean | undefined> => {
    const request = (path: string, timeoutMs: number) => fetchImpl(`${baseUrl.replace(/\/+$/, '')}${path}`, {
      headers: { ...headers, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
    });
    const infoResponse = await request('/api/info', INFO_TIMEOUT_MS);
    const info = infoSchema.safeParse(infoResponse.ok ? await infoResponse.json() : null);
    if (!info.success) return undefined;
    const process = JSON.stringify([baseUrl, info.data.version, info.data.pid]);
    if (known?.process === process) return known.supported;
    const response = await request('/openapi.json', DOCUMENT_TIMEOUT_MS);
    if (response.status >= 500) return undefined;
    const supported = await listsRewindRoute(response);
    known = { process, supported };
    return supported;
  };

  return async (): Promise<boolean | undefined> => {
    const upstream = getUpstream();
    if (!upstream) return undefined;
    let check = active.get(upstream.baseUrl);
    if (!check) {
      check = read(upstream).catch(() => undefined).finally(() => active.delete(upstream.baseUrl));
      active.set(upstream.baseUrl, check);
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), answerWaitMs); });
    return Promise.race([check, late]).finally(() => clearTimeout(timer));
  };
};
