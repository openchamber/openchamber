import { binding } from '../../native.js';
import * as mappers from './mappers.js';
import * as search from './reference-search.js';
import { pullListSearchQuery } from './pull-list-query.js';
import { createContextCache } from './context-cache.js';
import { createHostPause } from './host-pause.js';
import { repositoryOfApiUrl } from './api-host.js';
import { readAssignablePeople } from './people.js';
import { fetchPullStack } from './pull-stack.js';
import { referencesField } from './references.js';
import { searchLinkedReference } from './linked-reference.js';
import { selectRequestedRepository } from './repo/requested-repository.js';
import { fetchReviewState } from './review-draft.js';
import { readPullContextParts } from './pull-context-reads.js';

const deps = { ...mappers, ...search, pullListSearchQuery, createContextCache, createHostPause, repositoryOfApiUrl,
  readAssignablePeople, fetchPullStack, referencesField, searchLinkedReference, selectRequestedRepository, fetchReviewState, readPullContextParts };
type API = typeof import('../../../contracts/lib/github/resources.js');
type Create = API['createGitHubResources'];
export const responseError = binding<API['responseError']>('github.responseError');
export const gitHubRefusalMessage = binding<API['gitHubRefusalMessage']>('github.refusalMessage');
export const createGitHubResources = binding<(wire: typeof deps, ...args: Parameters<Create>) => ReturnType<Create>>('github.resources').bind(null, deps);
