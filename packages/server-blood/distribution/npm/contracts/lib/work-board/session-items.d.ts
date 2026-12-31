import type { createTeamStatus } from '../session-lead/team-status.js';
import { type BoardItem } from './contracts.js';
export type Team = Awaited<ReturnType<ReturnType<typeof createTeamStatus>>>;
export declare const sessionItems: (team: Team) => BoardItem[];
