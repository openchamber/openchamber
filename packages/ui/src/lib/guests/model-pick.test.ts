import { afterEach, describe, expect, test } from 'bun:test';

import { requestGuestModelPick, useGuestModelPickStore, type GuestModelPickFrame } from './model-pick.ts';

const frame = (supported = true, clicked = true): GuestModelPickFrame => ({ guestId: 'workflow', supported: () => supported, clicked: () => clicked, holds: new Map() });
const ask = (from: GuestModelPickFrame) => requestGuestModelPick(from, null, null);
const refusal = (pick: Promise<{ providerID: string; modelID: string } | null>) => pick.then(() => null, (error: { code: string }) => error.code);
const releaseHolds = (from: GuestModelPickFrame) => { for (const release of from.holds.values()) release(); };

afterEach(() => useGuestModelPickStore.getState().request?.settle(null));

describe('requestGuestModelPick', () => {
  test('stays open until the user chooses, then hands back that model', async () => {
    const pick = ask(frame());
    const shown = useGuestModelPickStore.getState().request;
    expect(shown).toMatchObject({ guestId: 'workflow', directory: null, current: null });
    shown?.settle({ providerID: 'openai', modelID: 'gpt' });
    expect(await pick).toEqual({ providerID: 'openai', modelID: 'gpt' });
    expect(useGuestModelPickStore.getState().request).toBeNull();
  });

  test('refuses a second picker while one is open and leaves the first one alone', async () => {
    const first = ask(frame());
    expect(await refusal(ask(frame()))).toBe('HOST_REJECTED');
    useGuestModelPickStore.getState().request?.settle(null);
    expect(await first).toBeNull();
  });

  test('a frame that cannot show the picker, or no frame at all, is told so and nothing opens', async () => {
    expect(await refusal(ask(frame(false)))).toBe('UNSUPPORTED');
    expect(await refusal(requestGuestModelPick(undefined, null, null))).toBe('UNSUPPORTED');
    expect(await refusal(ask(frame(true, false)))).toBe('HOST_REJECTED');
    expect(useGuestModelPickStore.getState().request).toBeNull();
  });

  test('closes as cancelled when the frame that asked lets go of what it holds, and only for that frame', async () => {
    const owner = frame();
    const pick = ask(owner);
    releaseHolds(frame());
    expect(useGuestModelPickStore.getState().request).not.toBeNull();
    releaseHolds(owner);
    expect(await pick).toBeNull();
    expect(useGuestModelPickStore.getState().request).toBeNull();
  });

  test('a finished pick leaves nothing for the frame to release', async () => {
    const owner = frame();
    const pick = ask(owner);
    useGuestModelPickStore.getState().request?.settle({ providerID: 'openai', modelID: 'gpt' });
    await pick;
    expect(owner.holds.size).toBe(0);
  });

  test('ignores a late answer from a picker that already closed', async () => {
    const first = ask(frame());
    const stale = useGuestModelPickStore.getState().request;
    stale?.settle(null);
    expect(await first).toBeNull();
    const second = ask(frame());
    stale?.settle({ providerID: 'openai', modelID: 'gpt' });
    expect(useGuestModelPickStore.getState().request).not.toBeNull();
    useGuestModelPickStore.getState().request?.settle({ providerID: 'anthropic', modelID: 'claude' });
    expect(await second).toEqual({ providerID: 'anthropic', modelID: 'claude' });
  });
});
