import { brought } from './brought.ts';
import { signin } from './chain-signin.ts';
import { keys } from './chain-keys.ts';
import { sync } from './chain-sync.ts';
import { machines } from './chain-machines.ts';
import { moved, outside } from './chain-moved.ts';
import { kinds } from './chain-kinds.ts';
import type { Chain } from './steps.ts';

export type { Scene } from './steps.ts';

export const chains = new Map<string, Chain>([['signin', signin], ['keys', keys], ['sync', sync], ['machines', machines], ['moved', moved], ['kinds', kinds], ['outside', outside], ['brought', brought]]);
