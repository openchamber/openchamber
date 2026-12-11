import { expect, test } from 'bun:test';
import { createPendingDraftWorktreeRequest, rejectPendingDraftWorktreeRequest, waitForPendingDraftWorktreeRequest } from './pendingDraftWorktree';

// A draft can outlive the request it waits on, as after a server switch that
// cancelled its worktree. A request refused with a reason to keep gives that
// reason to the next wait, while the wait already on it gets the refusal; one
// refused without it is simply gone.
test('a request refused with a reason to keep answers a later wait with it', async () => {
  const kept = createPendingDraftWorktreeRequest();
  const dropped = createPendingDraftWorktreeRequest();
  const waiting = waitForPendingDraftWorktreeRequest(kept);
  void waitForPendingDraftWorktreeRequest(dropped).catch(() => undefined);
  rejectPendingDraftWorktreeRequest(kept, new Error('Message was not sent because the runtime changed.'), { refusal: new Error('The new worktree was not created') });
  rejectPendingDraftWorktreeRequest(dropped, new Error('Worktree creation cancelled'));
  await expect(waiting).rejects.toThrow('Message was not sent because the runtime changed.');
  await expect(waitForPendingDraftWorktreeRequest(kept)).rejects.toThrow('The new worktree was not created');
  await expect(waitForPendingDraftWorktreeRequest(dropped)).rejects.toThrow('Pending worktree request not found');
});
