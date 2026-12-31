import { randomBytes } from 'node:crypto';
import { binding } from '../../native.js';
import type { createGuestFrameGrants as create } from '../../../contracts/lib/guests/frame-grants.js';

const createStore = binding<(now: () => number, random: () => string) => ReturnType<typeof create>>('spaces.frameGrants');
export const createGuestFrameGrants: typeof create = ({
  now = () => Date.now(), randomGrant = () => randomBytes(24).toString('base64url'),
} = {}) => createStore(now, randomGrant);
