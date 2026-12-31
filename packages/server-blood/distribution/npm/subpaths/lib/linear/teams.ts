import { isPlainObject } from './parse.js';
import type { LinearRawConnection } from './issue-contracts.js';
import { isRecord } from '../shared/object-guards.js';
import { binding } from '../../native.js';
import { clearLinearAuth, getLinearAuth } from './auth.js';
import { fetchLinearGraphql, getValidLinearAccessToken } from './client.js';
import type { LinearTeam, listLinearTeams as List } from '../../../contracts/lib/linear/teams.js';
export type { LinearTeam };
const append = binding<(connection: LinearRawConnection | null, teams: LinearTeam[]) => string | null>('linear.teams');
const query = `query ListLinearTeams($first: Int!, $after: String) {
  teams(first: $first, after: $after) { nodes { id key name } pageInfo { hasNextPage endCursor } }
}`;
export const listLinearTeams: typeof List = async () => {
  try {
    const token = await getValidLinearAccessToken();
    if (!token) return { connected: false };
    const teams: LinearTeam[] = [];
    let after: string | null = null;
    for (let i = 0; i < 20; i++) {
      const page = await fetchLinearGraphql(token, query, after ? { first: 50, after } : { first: 50 });
      after = append(isPlainObject(page.teams) ? page.teams : null, teams);
      if (!after) break;
    }
    return { connected: true, teams };
  } catch (error) {
    if (!(isRecord(error) && error.status === 401)) throw error;
    clearLinearAuth(getLinearAuth()?.workspaceId);
    return { connected: false };
  }
};
