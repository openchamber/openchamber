import { z } from 'zod';

import { OpenChamberControlError, controlErrorFields } from './error.js';
import type { ControlInput } from './contracts.js';
import type { createExtensionWaitsRuntime } from '../extension-waits/runtime.js';
import type { createPrWatchRuntime } from '../pr-watch/runtime.js';
import type { createUsageReadAction } from './usage-read.js';
import type { createWatchRuntime } from '../watch/runtime.js';

function soleId(ids: string[], field: string) {
  if (ids.length > 1) throw new OpenChamberControlError(`Choose ${field}: ${ids.join(', ')} or pass all:true`, 400);
  return ids[0];
}

export async function dispatchWatch(runtime: Pick<ReturnType<typeof createWatchRuntime>, 'execute'>, owner: string,
  action: string, input: ControlInput, usage: ReturnType<typeof createUsageReadAction> | null, signal?: AbortSignal) {
  if (action === 'watch.stop') {
    const { all, ...args } = input;
    if (all !== true && args.watchId === undefined) {
      const list = z.object({ subscriptions: z.array(z.object({ watchId: z.string() })) }).parse(await runtime.execute(owner, 'watch.list', {}));
      args.watchId = soleId(list.subscriptions.map(s => s.watchId), 'watchId');
      if (!args.watchId) return { stopped: [] };
    }
    return runtime.execute(owner, action, args);
  }
  if (action !== 'watch.start') return runtime.execute(owner, action, input);
  const quota = [input.providerId, input.window, input.remainingPercent, input.reset].some(value => value !== undefined);
  const mode = input.mode ?? (quota ? 'quota' : 'batch');
  if (mode === 'batch') return runtime.execute(owner, action, { ...input, mode, minutes: input.minutes ?? 5 });
  if (mode === 'quota' && input.providerId && input.window === undefined && usage) {
    const { providers } = await usage({ providerId: input.providerId }, { signal });
    const provider = providers[0];
    if (!provider?.ok || !provider.usage) throw new OpenChamberControlError(provider?.error || 'Usage unavailable', 503);
    const windows = Object.keys(provider.usage.windows);
    if (windows.length !== 1) throw new OpenChamberControlError(`Choose a usage window: ${windows.join(', ')}`, 400);
    return runtime.execute(owner, action, { ...input, mode, window: windows[0] });
  }
  return runtime.execute(owner, action, { ...input, mode });
}

const describeCondition = (value: z.infer<ReturnType<typeof z.json>>): string => {
  if (Array.isArray(value)) return value.map(describeCondition).join(' or ');
  const condition = z.record(z.string(), z.json()).safeParse(value).data ?? {};
  if (condition.session) return `Session ${condition.session} finished`;
  if (condition.task) return `Task ${condition.task} finished`;
  if (condition.at) return `Alarm at ${condition.at}`;
  if (Array.isArray(condition.all)) return `All finished: ${condition.all.join(', ')}`;
  if (Array.isArray(condition.any)) return `One finished: ${condition.any.join(', ')}`;
  if (condition.silentMinutes) return `Silent for ${condition.silentMinutes} minutes`;
  if (condition.waitingMinutes) return `Waiting for ${condition.waitingMinutes} minutes`;
  return `Check progress: ${JSON.stringify(condition)}`;
};

export interface WaitActionRequest {
  action: string;
  input: ControlInput;
  sessionID: string;
  extensionWaits: ReturnType<typeof createExtensionWaitsRuntime>;
  prWatch: ReturnType<typeof createPrWatchRuntime> | null;
  resolveDirectory: () => Promise<string | null>;
}

export const dispatchWait = async ({ action, input, sessionID, extensionWaits, prWatch, resolveDirectory }: Omit<WaitActionRequest, 'extensionWaits'> & {
  extensionWaits: WaitActionRequest['extensionWaits'] | null;
}) => {
  if (!sessionID) throw new OpenChamberControlError(`${action} must be called from a session`, 400);
  try {
    if (action === 'pr.watch' || action === 'pr.unwatch') {
      if (!prWatch) throw new OpenChamberControlError('Waiting on a pull request is not available on this server', 503);
      if (action === 'pr.unwatch') return await prWatch.unwatch(sessionID, input.url);
      return await prWatch.watch({ sessionID, directory: await resolveDirectory(), url: input.url });
    }
    if (!extensionWaits) throw new OpenChamberControlError('Waits are not available on this server', 503);
    return await runWaitAction({ action, input, sessionID, extensionWaits, prWatch, resolveDirectory });
  } catch (error) {
    if (error instanceof OpenChamberControlError) throw error;
    const fields = controlErrorFields(error);
    const status = z.number().int().safeParse(fields?.status);
    throw new OpenChamberControlError(fields?.message ?? String(error), status.success ? status.data : 500);
  }
};

const EXTENSION_WAIT_ID_PREFIX = 'wait_';

const sourceSchema = z.string().trim();
const waitIdSchema = z.string().trim().min(1);
const startedSchema = z.union([
  z.object({ waiting: z.object({ waitId: z.string().min(1) }) }).transform(({ waiting }) => waiting.waitId),
  z.object({ watching: z.object({ url: z.string().min(1) }) }).transform(({ watching }) => watching.url),
]);
const jsonTextSchema = z.string().transform((text, context) => {
  try {
    return JSON.parse(text);
  } catch {
    context.addIssue({ code: 'custom', message: 'not JSON' });
    return z.NEVER;
  }
});
const prWaitArgsSchema = z.strictObject({ url: z.unknown() });

const readPrWaitUrl = (input: ControlInput) => {
  const text = jsonTextSchema.safeParse(input.args);
  const args = prWaitArgsSchema.safeParse(text.success ? text.data : input.args);
  if (!args.success) {
    const unknown = args.error.issues.find((issue) => issue.code === 'unrecognized_keys');
    if (unknown) throw new OpenChamberControlError(`Unknown argument ${JSON.stringify(unknown.keys[0])}; a pull request wait takes url`, 400);
  }
  return (args.success ? args.data.url : undefined) ?? input.url;
};

const readWaitId = (input: ControlInput) => {
  const waitId = waitIdSchema.safeParse(input.waitId);
  if (waitId.success) return waitId.data;
  const url = waitIdSchema.safeParse(input.url);
  return url.success ? url.data : undefined;
};

const runAction = async ({ action, input, sessionID, extensionWaits, prWatch, resolveDirectory }: WaitActionRequest) => {
  const prSource = prWatch?.waitSource() ?? null;

  if (action === 'wait.list') {
    const raw = await extensionWaits.listWaits(sessionID);
    const listed = { ...raw, sources: raw.sources.map(source => source.source === 'alarm'
      ? { ...source, params: { ...source.params, note: { type: 'string', required: false, description: 'Repeated in the wake' } } } : source) };
    if (!prSource || !prWatch) return listed;
    const { sources } = listed;
    const afterTimer = sources.findIndex(({ source }) => source === 'timer') + 1;
    return {
      sources: [...sources.slice(0, afterTimer), prSource, ...sources.slice(afterTimer)],
      waiting: [...await prWatch.listWaits(sessionID), ...listed.waiting],
    };
  }

  if (action === 'wait.stop') {
    let waitId = readWaitId(input);
    if (!waitId && input.all !== true) {
      const { waiting } = await extensionWaits.listWaits(sessionID);
      const pulls = prSource && prWatch ? await prWatch.listWaits(sessionID) : [];
      waitId = soleId([...waiting, ...pulls].map(w => w.waitId), 'waitId');
      if (!waitId) return { waiting: [], stopped: 0 };
    }
    if (!prSource || !prWatch) return extensionWaits.stopWaits(sessionID, waitId);
    if (waitId && !waitId.startsWith(EXTENSION_WAIT_ID_PREFIX)) {
      await extensionWaits.load();
      const others = extensionWaits.snapshot().waits.filter((wait) => wait.sessionID === sessionID);
      const { stopped } = await prWatch.unwatch(sessionID, waitId);
      if (!stopped) throw new OpenChamberControlError(`This session has no wait ${waitId}; wait.list names its waits`, 404);
      return { waiting: [...await prWatch.listWaits(sessionID), ...others], stopped: 1 };
    }
    const pulls = await prWatch.listWaits(sessionID);
    const result = await extensionWaits.stopWaits(sessionID, waitId);
    if (waitId) return { waiting: [...pulls, ...result.waiting], stopped: result.stopped };
    try {
      await prWatch.unwatch(sessionID);
    } catch (error) {
      throw new OpenChamberControlError(`Stopped ${result.stopped} timer and extension waits, but the pull request waits go on: ${controlErrorFields(error)?.message ?? error}`, 500);
    }
    return { waiting: result.waiting, stopped: pulls.length + result.stopped };
  }

  const directory = await resolveDirectory();
  const source = sourceSchema.safeParse(input.source);
  if (prSource && prWatch && source.success && source.data === prSource.source) {
    return prWatch.watch({ sessionID, directory, url: readPrWaitUrl(input) });
  }
  const args = z.record(z.string(), z.json()).safeParse(input.args).data;
  if (args?.when !== undefined && (input.source === undefined || input.source === 'alarm')) {
    args.note ??= describeCondition(args.when).slice(0, 1000);
    return extensionWaits.startWait({ sessionID, directory, source: 'alarm', args });
  }
  return extensionWaits.startWait({ sessionID, directory, source: input.source, args: input.args });
};

export const runWaitAction = async (request: WaitActionRequest) => {
  if (request.action !== 'wait.start') return runAction(request);
  const { waitId: _replaced, ...input } = request.input;
  const replaced = waitIdSchema.safeParse(request.input.waitId);
  const started = await runAction({ ...request, input });
  if (!replaced.success) return started;
  const waitId = replaced.data;
  const created = startedSchema.safeParse(started);
  if (created.success && (waitId === created.data || waitId.startsWith(`${created.data}/`))) return started;
  try {
    await runAction({ ...request, action: 'wait.stop', input: { waitId } });
  } catch (error) {
    const fields = controlErrorFields(error);
    if (fields?.statusCode !== 404 && fields?.status !== 404) throw error;
  }
  return started;
};
