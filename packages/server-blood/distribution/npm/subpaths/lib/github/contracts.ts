import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/github/contracts.js');

export const isDiscoveryText = binding<Contract['isDiscoveryText']>('github.isDiscoveryText');
export const isCacheIdentity = binding<Contract['isCacheIdentity']>('github.isCacheIdentity');
export const retainedEntry = binding<Contract['retainedEntry']>('github.retainedEntry');
export const referenceDirectory = binding<Contract['referenceDirectory']>('github.referenceDirectory');
export const livePage = binding<Contract['livePage']>('github.livePage');
export const referenceNodeAt = binding<Contract['referenceNodeAt']>('github.referenceNodeAt');
export const hasProperty = binding<Contract['hasProperty']>('github.hasProperty');
export const fieldAt = binding<Contract['fieldAt']>('github.fieldAt');
export const gqlPath = binding<Contract['gqlPath']>('github.gqlPath');
export const requireField = binding<Contract['requireField']>('github.requireField');

import { z } from 'zod';
export const graphqlAliasesSchema = z.record(z.string(), z.unknown()).catch({});
