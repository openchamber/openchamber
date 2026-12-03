import { z } from 'zod';

import { announceOwnTurn } from '@/components/chat/lib/scroll/turnAnchor';
import type { JsonValue } from '@/lib/opencode/model';
import { runtimeFetch } from './runtime-fetch';

const errorSchema = z.object({ error: z.string().min(1) }).catch({ error: '' });
export async function answerRenderedPage(input: {
    sessionId: string;
    callId: string;
} & ({ summary: string; data: JsonValue } | { notDrawn: string[] } | { declined: true })): Promise<void> {
    const answered = 'summary' in input;
    if (answered) announceOwnTurn(input.sessionId, 'answered');
    try {
        const response = await runtimeFetch('/api/openchamber/render/answer', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(input),
        });
        if (response.ok) return;
        const payload = errorSchema.parse(await response.json().catch(() => null));
        throw new Error(payload.error || `The answer was not delivered (${response.status})`);
    } catch (error) {
        if (answered) announceOwnTurn(input.sessionId, 'failed');
        throw error;
    }
}
