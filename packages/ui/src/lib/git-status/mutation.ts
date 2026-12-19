import { getRegisteredRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { runtimeFetch, type RuntimeFetchOptions } from '../runtime-fetch';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { notifyGitStatusInvalidated } from '../gitStatusInvalidation';
import { isAmbiguousTransportFailure } from '../relay/transport-error';

const mutationOwner = new WeakMap<Response, { runtimeKey: string; trackIndexWrite: boolean }>();
const ambiguousIndexWrites = new Map<string, symbol>();
const MAX_AMBIGUOUS_REPOSITORIES = 100;
const repositoryKey = (runtimeKey: string, directory: string) => JSON.stringify([runtimeKey, directory.trim()]);

const rememberAmbiguousIndexWrite = (runtimeKey: string, directory: string) => {
  const key = repositoryKey(runtimeKey, directory);
  ambiguousIndexWrites.delete(key);
  ambiguousIndexWrites.set(key, Symbol());
  if (ambiguousIndexWrites.size > MAX_AMBIGUOUS_REPOSITORIES) {
    const oldest = ambiguousIndexWrites.keys().next();
    if (!oldest.done) ambiguousIndexWrites.delete(oldest.value);
  }
  notifyGitStatusInvalidated(directory, runtimeKey);
};

export const indexWriteReconciliation = (runtimeKey: string, directory: string): (() => void) | undefined => {
  const key = repositoryKey(runtimeKey, directory);
  const pending = ambiguousIndexWrites.get(key);
  if (pending === undefined) return;
  return () => {
    if (ambiguousIndexWrites.get(key) === pending) ambiguousIndexWrites.delete(key);
  };
};

export const fetchStatusMutation = async (path: string, directory: string, init: RuntimeFetchOptions, trackIndexWrite = false): Promise<Response> => {
  const runtimeKey = getRuntimeKey();
  try {
    const response = await runtimeFetch(path, { ...init, query: directory ? { directory } : undefined, isCurrentVisit: captureRuntimeInstance() });
    mutationOwner.set(response, { runtimeKey, trackIndexWrite });
    return response;
  } catch (error) {
    if (trackIndexWrite && isAmbiguousTransportFailure(error)) rememberAmbiguousIndexWrite(runtimeKey, directory);
    throw error;
  }
};

export const invalidateGitMutationResponse = (directory: string, response: Response): void => {
  const owner = mutationOwner.get(response);
  if (owner) notifyGitStatusInvalidated(directory, owner.runtimeKey);
};

export const completeStatusMutation = async <T>(directory: string, response: Response): Promise<T> => {
  // SAFETY: every caller rejects non-ok responses before reaching here, and on
  // success each git route returns the body declared by that route's return
  // type in `./api/types`. The assertion names that per-route contract; there is
  // no narrower type available at this shared success path.
  const result = await response.json().catch((error: unknown) => {
    const owner = mutationOwner.get(response);
    if (owner?.trackIndexWrite && isAmbiguousTransportFailure(error)) rememberAmbiguousIndexWrite(owner.runtimeKey, directory);
    throw error;
  }) as T;
  invalidateGitMutationResponse(directory, response);
  return result;
};

export const runtimeStatusMutation = async <T>(directory: string, mutation: Promise<T>, invalidateOnFailure = false): Promise<T> => {
  if (!getRegisteredRuntimeAPIs()?.runtime?.isVSCode) return mutation;
  const runtimeKey = getRuntimeKey();
  let succeeded = false;
  try {
    const result = await mutation;
    succeeded = true;
    return result;
  } finally {
    if (succeeded || invalidateOnFailure) notifyGitStatusInvalidated(directory, runtimeKey);
  }
};
