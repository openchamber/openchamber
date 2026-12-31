import { SERVICE_MARKS_MAX } from '@openchamber/sdk';
import { binding } from '../../native.js';
import { guestFeature } from '../../guest-feature.js';
import { guestIdOfServiceToken } from './service.js';
import type { GuestRecord } from './contracts.js';
import type * as API from '../../../contracts/lib/guests/marks.js';

type Marks = typeof API.guestMarks;
type Group = { token: string; marks: Map<string, ReturnType<Marks['list']>[number]> };
type Context = [Map<string, Group>, typeof guestIdOfServiceToken];
const change = binding<(...args: [...Context, ...Required<Parameters<Marks['set']>>, number]) => ReturnType<Marks['set']>>('spaces.markSet');
const list = binding<(...args: [...Context, string]) => ReturnType<Marks['list']>>('spaces.markList');
export const mayGuestShowMarks = (guest: GuestRecord) => guestFeature(guest, 'marks');
export const createGuestMarks: typeof API.createGuestMarks = ({ guestIdOfToken = guestIdOfServiceToken } = {}) => {
  const held = new Map<string, Group>();
  return {
    set: (id, token, target, mark, permit = () => true) =>
      change(held, guestIdOfToken, id, token, target, mark, permit, SERVICE_MARKS_MAX),
    clearGuest: id => held.delete(id),
    dropEnded(id) {
      const current = held.get(id);
      return !!current && guestIdOfToken(current.token) !== id && held.delete(id);
    },
    list: id => list(held, guestIdOfToken, id),
  };
};
export const guestMarks = createGuestMarks();
