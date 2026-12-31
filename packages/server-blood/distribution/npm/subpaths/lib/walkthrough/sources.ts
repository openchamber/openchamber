import { binding } from '../../native.js';
import { getCommitDiff, getDiff, getRangeDiff, getUntrackedDiffs, listUntrackedPaths } from '../git/service.js';
import { isString } from '../shared/object-guards.js';
import { joinProjectPath } from '../source-control/project-path.js';
import type * as API from '../../../contracts/lib/walkthrough/sources.js';
import type { PullRequestOptions } from '../../../contracts/lib/walkthrough/routes.js';
import type { WalkthroughSource } from './contracts.js';
import type { DiffSection } from './digest.js';
export type { SourceRequest } from '../../../contracts/lib/walkthrough/sources.js';

const parse = binding<(...input: Parameters<typeof API.parseSource>) => WalkthroughSource | string>('walkthrough.source');
const key = binding<(source: WalkthroughSource, join: typeof joinProjectPath) => string>('walkthrough.sourceKey');

export class WalkthroughSourceError extends Error {
  declare statusCode: number;
  declare code?: string;

  constructor(message: string, statusCode = 400, code?: string) {
    super(message);
    this.statusCode = statusCode;
    if (code) this.code = code;
  }
}

export const parseSource: typeof API.parseSource = raw => {
  const source = parse(raw);
  if (isString(source)) throw new WalkthroughSourceError(source);
  return source;
};
export const sourceKey: typeof API.sourceKey = source => key(source, joinProjectPath);

const section = (scope: string, patch: string): DiffSection[] => patch?.trim() ? [{ scope, patch }] : [];

async function workingPatch(directory: string) {
  const patch = await getDiff(directory, { staged: false });
  const paths = await listUntrackedPaths(directory);
  const untracked = paths.length ? await getUntrackedDiffs(directory, paths) : [];
  return [patch, ...untracked].filter(value => value?.trim()).join('\n');
}

export const loadSourceSections: typeof API.loadSourceSections = async (directory, source, { getPullRequestDiff, readContext } = {}) => {
  switch (source.kind) {
    case 'working-tree': {
      const staged = source.scope === 'working' ? [] : section('staged', await getDiff(directory, { staged: true }));
      const working = source.scope === 'staged' ? [] : section('working', await workingPatch(directory));
      return { sections: [...staged, ...working] };
    }
    case 'branch':
      return { sections: section('branch', await getRangeDiff(directory, { base: source.baseRef, head: source.headRef, includeWorkingTree: true })) };
    case 'commit':
      return { sections: section('commit', await getCommitDiff(directory, { hash: source.hash })) };
    default: {
      if (!(getPullRequestDiff instanceof Function)) throw new WalkthroughSourceError('Pull request diffs are unavailable', 500);
      const options: PullRequestOptions = { sourceRepo: source.sourceRepo ?? null };
      if (source.revision) options.revision = source.revision;
      const { patch } = await getPullRequestDiff(directory, source.number, readContext, options);
      if (patch && !isString(patch)) throw new TypeError('patch.trim is not a function');
      return { sections: isString(patch) ? section(`pr:${source.number}`, patch) : [] };
    }
  }
};
