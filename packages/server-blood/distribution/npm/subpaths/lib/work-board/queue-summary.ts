import { binding } from '../../native.js';
import { members, coordinatorTask } from '../pools/coordinator.js';
import { parked } from '../pools/member-wait.js';
import type { Squad } from './squad-items.js';

const sources = { members, coordinatorTask, parked, oldest: (a: { age: number }, b: { age: number }) => b.age - a.age };
const summary = binding<(squads: Squad[], ports: typeof sources) => { header: string; footer: string }>('board.queue');
export const queueSummary = (squads: Squad[]) => summary(squads, sources);
