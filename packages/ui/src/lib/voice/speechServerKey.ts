import { z } from 'zod';

import { runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeKey } from '@/lib/runtime-switch';

const keyIds = new Map<string, string>();

export const rememberSpeechServerKeyId = (runtimeKey: string, keyId: string | undefined): void => {
  if (keyId !== undefined) keyIds.set(runtimeKey, keyId);
};

const approvalSchema = z.object({ approval: z.enum(['added', 'kept', 'refused']) });

export type KeyApproval = z.infer<typeof approvalSchema>['approval'] | 'failed';

export const requestApproval = async (body: { baseURL: string; keyId: string; keyProvider?: string }): Promise<KeyApproval> => {
  try {
    const response = await runtimeFetch('/api/tts/voices/approval', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const answer = approvalSchema.safeParse(await response.json());
    return answer.success ? answer.data.approval : 'failed';
  } catch {
    return 'failed';
  }
};

export const approveSpeechServer = async (baseURL: string): Promise<boolean> => {
  const keyId = keyIds.get(getRuntimeKey());
  if (keyId === undefined) return false;
  const approval = await requestApproval({ baseURL, keyId });
  return approval === 'added' || approval === 'refused';
};
