import { z } from 'zod';
import { binding } from '../../native.js';
import { OpenChamberControlError, controlErrorFields } from './error.js';
import type { ControlInput } from '../../../contracts/lib/openchamber-control/contracts.js';
import type * as API from '../../../contracts/lib/openchamber-control/waits.js';
export type * from '../../../contracts/lib/openchamber-control/waits.js';

type Failure = typeof OpenChamberControlError;
type WatchInput = Parameters<Parameters<typeof API.dispatchWatch>[0]['execute']>[2];
type Resolved = { stopped: string[] } | { input: WatchInput };
type WatchPlan = Resolved | { list: true } | { usage: { providerId: unknown } };
const watch = binding<(error: Failure, action: string, input: ControlInput, usage: boolean) => WatchPlan>('control.watch');
const resolved = binding<(error: Failure, action: string, input: ControlInput, usage: boolean, items: unknown[]) => Resolved>('control.watch');
const subscriptions = z.object({ subscriptions: z.array(z.object({ watchId: z.string() })) });
export const dispatchWatch: typeof API.dispatchWatch = async (runtime, owner, action, input, usage, signal) => {
  const plan = watch(OpenChamberControlError, action, input, Boolean(usage));
  let decision: Resolved;
  if ('list' in plan) {
    const list = subscriptions.parse(await runtime.execute(owner, 'watch.list', {}));
    decision = resolved(OpenChamberControlError, action, input, Boolean(usage), list.subscriptions);
  } else if ('usage' in plan) {
    if (!usage) throw new OpenChamberControlError('Usage unavailable', 503);
    const { providers } = await usage(plan.usage, { signal });
    decision = resolved(OpenChamberControlError, action, input, true, providers);
  } else decision = plan;
  return 'input' in decision ? runtime.execute(owner, action, decision.input) : decision;
};

type Request = API.WaitActionRequest;
type Pull = NonNullable<Request['prWatch']>;
type Source = ReturnType<Pull['waitSource']> | null;
type WaitResult = Awaited<ReturnType<typeof API.runWaitAction>>;
type Stop = { id: string | undefined; pull: boolean } | { waiting: []; stopped: 0 };
const list = binding<(raw: Awaited<ReturnType<Request['extensionWaits']['listWaits']>>, source: Source, pulls: unknown[]) => WaitResult>('control.waitList');
const stop = binding<(error: Failure, input: ControlInput, source: Source) => Stop | { list: true }>('control.waitStop');
const select = binding<(error: Failure, input: ControlInput, source: Source, waiting: unknown[]) => Stop>('control.waitStop');
const start = binding<(error: Failure, input: ControlInput, source: Source, args: ControlInput['args']) =>
  { url: unknown } | { source: unknown; args: unknown }>('control.waitStart');
const replaced = binding<(id: ControlInput['waitId'], result: WaitResult) => string | undefined>('control.waitReplace');
const parameters = z.record(z.string(), z.json());
async function perform({ action, input, sessionID, extensionWaits: waits, prWatch: pr, resolveDirectory }: Request): Promise<WaitResult> {
  const source = pr?.waitSource() ?? null;
  if (action === 'wait.list') {
    return list(await waits.listWaits(sessionID), source, source && pr ? await pr.listWaits(sessionID) : []);
  }
  if (action === 'wait.stop') {
    let plan = stop(OpenChamberControlError, input, source);
    if ('list' in plan) {
      const { waiting } = await waits.listWaits(sessionID);
      const pulls = source && pr ? await pr.listWaits(sessionID) : [];
      plan = select(OpenChamberControlError, input, source, [...waiting, ...pulls]);
    }
    if ('stopped' in plan) return plan;
    const { id, pull } = plan;
    if (!source || !pr) return waits.stopWaits(sessionID, id);
    if (pull) {
      await waits.load();
      const others = waits.snapshot().waits.filter(item => item.sessionID === sessionID);
      const { stopped } = await pr.unwatch(sessionID, id);
      if (!stopped) throw new OpenChamberControlError(`This session has no wait ${id}; wait.list names its waits`, 404);
      return { waiting: [...await pr.listWaits(sessionID), ...others], stopped: 1 };
    }
    const pulls = await pr.listWaits(sessionID);
    const result = await waits.stopWaits(sessionID, id);
    if (id) return { waiting: [...pulls, ...result.waiting], stopped: result.stopped };
    try { await pr.unwatch(sessionID); }
    catch (error) {
      throw new OpenChamberControlError(`Stopped ${result.stopped} timer and extension waits, but the pull request waits go on: ${controlErrorFields(error)?.message ?? error}`, 500);
    }
    return { waiting: result.waiting, stopped: result.stopped + pulls.length };
  }
  const directory = await resolveDirectory();
  const args = start(OpenChamberControlError, input, source, parameters.safeParse(input.args).data);
  if ('url' in args) {
    if (!pr) throw new OpenChamberControlError('Waiting on a pull request is not available on this server', 503);
    return pr.watch({ sessionID, directory, url: args.url });
  }
  return waits.startWait({ sessionID, directory, ...args });
}
export const runWaitAction: typeof API.runWaitAction = async request => {
  if (request.action !== 'wait.start') return perform(request);
  const { waitId, ...input } = request.input;
  const started = await perform({ ...request, input });
  const prior = replaced(waitId, started);
  if (prior) {
    try { await perform({ ...request, action: 'wait.stop', input: { waitId: prior } }); }
    catch (error) {
      const failure = controlErrorFields(error);
      if (failure?.status !== 404 && failure?.statusCode !== 404) throw error;
    }
  }
  return started;
};
export const dispatchWait: typeof API.dispatchWait = async request => {
  const { action, input, sessionID, prWatch, extensionWaits, resolveDirectory } = request;
  if (!sessionID) throw new OpenChamberControlError(`${action} must be called from a session`, 400);
  try {
    if (action === 'pr.watch' || action === 'pr.unwatch') {
      if (!prWatch) throw new OpenChamberControlError('Waiting on a pull request is not available on this server', 503);
      if (action === 'pr.unwatch') return await prWatch.unwatch(sessionID, input.url);
      return await prWatch.watch({ sessionID, directory: await resolveDirectory(), url: input.url });
    }
    if (!extensionWaits) throw new OpenChamberControlError('Waits are not available on this server', 503);
    return await runWaitAction({ ...request, extensionWaits });
  } catch (error) {
    if (error instanceof OpenChamberControlError) throw error;
    const fields = controlErrorFields(error);
    throw new OpenChamberControlError(fields?.message ?? String(error), z.number().int().safeParse(fields?.status).data ?? 500);
  }
};
