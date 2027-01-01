// Kept apart from scenes.ts: the scene files need the list while scenes.ts is still loading them.
import type { Role } from './scenes.ts';

export const roles: Role[] = ['device', 'hub', 'none', 'revoked', 'wrong cookie', 'foreign origin', 'no origin'];
