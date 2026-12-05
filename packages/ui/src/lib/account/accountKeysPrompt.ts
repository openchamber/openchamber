import { create } from 'zustand';

import { accountStorageBackend } from './storage';

export type AccountKeysNeed = 'enrolment' | 'setup';

export type AccountKeysPrompt = { accountId: string; need: AccountKeysNeed; finish: (ready: boolean) => void };

export const useAccountKeysPromptStore = create<{ prompt: AccountKeysPrompt | null }>(() => ({ prompt: null }));

export const requestAccountKeys = (accountId: string, need: AccountKeysNeed): Promise<boolean> => new Promise((resolve) => {
  useAccountKeysPromptStore.getState().prompt?.finish(false);
  const prompt: AccountKeysPrompt = {
    accountId,
    need,
    finish: (ready) => {
      if (useAccountKeysPromptStore.getState().prompt === prompt) useAccountKeysPromptStore.setState({ prompt: null });
      resolve(ready);
    },
  };
  useAccountKeysPromptStore.setState({ prompt });
});

const rollBack = async (accountId: string): Promise<void> => {
  const backend = await accountStorageBackend();
  const keys = (await backend.keys()).accounts.find((entry) => entry.accountId === accountId);
  if (keys?.draft) await backend.discardDraft(accountId);
  if (keys?.keys === 'waiting-approval') await backend.cancelEnrolment(accountId);
};

export const cancelAccountKeysPrompt = (): void => {
  const prompt = useAccountKeysPromptStore.getState().prompt;
  if (!prompt) return;
  prompt.finish(false);
  void rollBack(prompt.accountId).catch(() => undefined);
};

export const promptAccountKeys = async (accountId: string, need: AccountKeysNeed): Promise<boolean> => {
  if (need === 'setup') {
    await accountStorageBackend().then((backend) => backend.beginSetup(accountId)).catch(() => undefined);
  }
  return requestAccountKeys(accountId, need);
};
