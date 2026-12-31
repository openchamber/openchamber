import { createHash } from 'node:crypto';
import { isRecord, isString } from '../shared/object-guards.js';
import { sourceControlProviderDescriptors } from '../source-control/provider-descriptors.js';
import type * as API from '../../../contracts/lib/walkthrough/pull-request.js';
import type { Json } from '../source-control/provider-contract.js';
export type { ChangeRequestFileInput, ChangeRequestReadInput, PullRequestFileReadOptions, PullRequestReadOptions } from '../../../contracts/lib/walkthrough/pull-request.js';

const capabilities = (provider: string) => sourceControlProviderDescriptors.get(provider)?.capabilities;
export const supportsChangeRequestPatch: typeof API.supportsChangeRequestPatch = provider => capabilities(provider)?.changeRequestPatch === true;
export const supportsChangeRequestRevisions: typeof API.supportsChangeRequestRevisions = provider => capabilities(provider)?.revisions === true;

const DATA_URL = /^data:[^,]*;base64,/;
function blobId(value: Json | undefined) {
  if (!isString(value) || !DATA_URL.test(value)) return null;
  const bytes = Buffer.from(value.replace(DATA_URL, ''), 'base64');
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

const NOUNS = { pullRequest: 'Pull request', mergeRequest: 'Merge request', change: 'Change request' };
function label(provider: string | undefined, number: number) {
  const descriptor = sourceControlProviderDescriptors.get(provider ?? '');
  const noun = (descriptor && NOUNS[descriptor.terminology.changeRequest]) ?? NOUNS.change;
  return `${noun} ${descriptor?.referencePrefix.changeRequest ?? '#'}${number}`;
}

const withRevision = <Input extends API.ChangeRequestReadInput>(input: Input, revision: string | undefined) => revision ? { ...input, revision } : input;
const unavailable = () => Object.assign(new Error('Change request reads are unavailable'),
  { statusCode: 501, code: 'SOURCE_CONTROL_BINDING_UNAVAILABLE' });

export const getPullRequestDiff: typeof API.getPullRequestDiff = async (_directory, number, context,
  { allowEmpty = false, sourceRepo = null, revision, readChangeRequestPatch } = {}) => {
  if (!(readChangeRequestPatch instanceof Function)) throw unavailable();
  const result = await readChangeRequestPatch(withRevision({ context, number, sourceRepo }, revision));
  if (result === null || result === undefined) throw new TypeError(`Cannot destructure property 'patch' of '(intermediate value)' as it is ${result}.`);
  const { patch, meta } = isRecord(result) ? result : {};
  if (allowEmpty) return { patch, meta };
  if (patch === null || patch === undefined) throw new TypeError(`Cannot read properties of ${patch} (reading 'trim')`);
  if (!isString(patch)) throw new TypeError('patch.trim is not a function');
  if (!patch.trim()) throw Object.assign(new Error(`${label(context?.provider, number)} has no diff`), { statusCode: 404, code: 'empty-diff' });
  return { patch, meta };
};

export const getPullRequestFileContents: typeof API.getPullRequestFileContents = async (_directory, number, context,
  { path, previousPath, status, sourceRepo = null, revision, binary = false, readChangeRequestFile }) => {
  if (!(readChangeRequestFile instanceof Function)) throw unavailable();
  const result = await readChangeRequestFile(withRevision({ context, number, sourceRepo, path, previousPath, status, binary: binary || undefined }, revision));
  if (!binary || !isRecord(result)) return result;
  return { ...result, originalBlob: blobId(result.original), modifiedBlob: blobId(result.modified) };
};
