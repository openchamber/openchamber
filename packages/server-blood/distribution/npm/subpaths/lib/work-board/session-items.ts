import { binding } from '../../native.js';
import type { BoardItem } from './contracts.js';
import type { createTeamStatus } from '../session-lead/team-status.js';

export type Team = Awaited<ReturnType<ReturnType<typeof createTeamStatus>>>;
export const sessionItems = binding<(team: Team) => BoardItem[]>('board.sessions');
