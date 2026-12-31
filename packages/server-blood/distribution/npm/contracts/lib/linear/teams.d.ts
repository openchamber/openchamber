import type { Connected } from '../trackers/tracker-contract.js';
export interface LinearTeam {
    id: string;
    key: string;
    name: string;
}
export declare function listLinearTeams(): Promise<Connected<{
    teams: LinearTeam[];
}>>;
