import type { serviceHostCallSchema } from '@openchamber/sdk/schemas';
import type { z } from 'zod';
import type { GuestRecord } from './contracts.js';
type MarkInput = Extract<z.infer<typeof serviceHostCallSchema>, {
    method: 'marks.set';
}>['input'];
type MarkEntry = {
    target: MarkInput['target'];
    mark: NonNullable<MarkInput['mark']>;
};
export declare const mayGuestShowMarks: (guest: GuestRecord) => any;
export declare const createGuestMarks: ({ guestIdOfToken }?: {
    guestIdOfToken?: (token: string) => string | null;
}) => {
    set: (guestId: string, token: string, target: MarkInput['target'], mark: MarkInput['mark'], mayChange?: () => boolean) => 'changed' | 'unchanged' | 'full' | 'limited' | 'ended';
    clearGuest: (guestId: string) => boolean;
    dropEnded: (guestId: string) => boolean;
    list: (guestId: string) => MarkEntry[];
};
export declare const guestMarks: {
    set: (guestId: string, token: string, target: MarkInput['target'], mark: MarkInput['mark'], mayChange?: () => boolean) => 'changed' | 'unchanged' | 'full' | 'limited' | 'ended';
    clearGuest: (guestId: string) => boolean;
    dropEnded: (guestId: string) => boolean;
    list: (guestId: string) => MarkEntry[];
};
export {};
