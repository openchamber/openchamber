import { binding } from '../../native.js';
import { asNonEmptyString } from '../shared/guards.js';
import { isAutoModel } from '../routing/defaults.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type * as API from '../../../contracts/lib/openchamber-sessions/catalog-models.js';
export type { ModelSelection } from '../../../contracts/lib/openchamber-sessions/catalog-models.js';

export const findCatalogModel = binding<typeof API.findCatalogModel>('models.find');
export const isModelHidden = binding<typeof API.isModelHidden>('models.hidden');
const missing = binding<(...args: [...Parameters<typeof API.isMissingFromCatalog>, typeof isAutoModel, (typeof OpenChamberControlError)?]) => boolean>('models.missing');
const fallback = binding<(...args: [...Parameters<typeof API.resolveFallbackModel>, typeof asNonEmptyString]) => ReturnType<typeof API.resolveFallbackModel>>('models.fallback');
export const isMissingFromCatalog: typeof API.isMissingFromCatalog = (rows, model) => missing(rows, model, isAutoModel);
export const requireListedDefault: typeof API.requireListedDefault = (rows, model) => { missing(rows, model, isAutoModel, OpenChamberControlError); };
export const resolveFallbackModel: typeof API.resolveFallbackModel = (rows, hidden) => fallback(rows, hidden, asNonEmptyString);
