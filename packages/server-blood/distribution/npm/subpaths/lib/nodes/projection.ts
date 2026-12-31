import { binding } from '../../native.js';
import type * as Projection from '../../../contracts/lib/nodes/projection.js';

const copy = (record: import('../../../contracts/lib/event-stream/contracts.js').JsonObject) => ({ ...record });
type Project = typeof Projection.projectDelegatedParent;
type Native = (...args: [...Parameters<Project>, typeof copy]) => ReturnType<Project>;
const parent = binding<Native>('spaces.projectParent');
const event = binding<Native>('spaces.projectEvent');
export const projectDelegatedParent: Project = (record, parentOf) => parent(record, parentOf, copy);
export const projectDelegatedEvent: Project = (payload, parentOf) => event(payload, parentOf, copy);
