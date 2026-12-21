import { z } from 'zod';

import type { JsonValue } from '@/lib/opencode/model';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { runtimeFetch } from './runtime-fetch';

const errorSchema = z.object({ error: z.string().min(1) }).catch({ error: '' });
export async function answerRenderedPage(input: {
    sessionId: string;
    callId: string;
} & ({ summary: string; data: JsonValue } | { notDrawn: string[] } | { drawn: true } | { declined: true })): Promise<void> {
    const response = await runtimeFetch('/api/openchamber/render/answer', {
        directory: useSessionUIStore.getState().getDirectoryForSession(input.sessionId),
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
    });
    if (response.ok) return;
    const payload = errorSchema.parse(await response.json().catch(() => null));
    throw new Error(payload.error || `The answer was not delivered (${response.status})`);
}
