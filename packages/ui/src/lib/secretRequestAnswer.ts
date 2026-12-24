import { z } from 'zod';

import { captureSecretRoute, type SecretRoute } from './environmentApi';
import { nodeIdOfLocation } from './locations/location';
import { getActiveRelayTunnel } from './relay/runtime-tunnel';
import { buildRuntimeFetchUrl, runtimeFetch, type RuntimeFetchOptions } from './runtime-fetch';
import { withDeadline } from './timing/withDeadline';

const errorSchema = z.object({ error: z.string().min(1) }).catch({ error: '' });

type SecretAction = 'fields' | 'answer' | 'forget-saved';

export const secretRoute = (directory: string | undefined, action: SecretAction) => {
    const nodeId = nodeIdOfLocation(directory);
    if (nodeId) return { path: `/api/openchamber/nodes/${encodeURIComponent(nodeId)}/secret/${action}`, directory: undefined, onMachine: true };
    return { path: `/api/openchamber/secret/${action}`, directory, onMachine: false };
};

const LOOPBACK_HOST = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i;
const ABSOLUTE_URL = /^[a-z][a-z\d+.-]*:\/\//i;

const reachesServerSecurely = (path: string) => {
    if (getActiveRelayTunnel()) return true;
    const target = buildRuntimeFetchUrl(path);
    const url = ABSOLUTE_URL.test(target) ? new URL(target) : new URL(target, window.location.href);
    return url.protocol === 'https:' || LOOPBACK_HOST.test(url.hostname);
};

const CONNECTION_PATH = '/api/openchamber/secret/connection';
const connectionSchema = z.object({ canSendValues: z.boolean() });

export type SecretConnection = { canSendValues: boolean; route: SecretRoute };

const judgeConnection = async (signal: AbortSignal): Promise<boolean | null> => {
    const response = await runtimeFetch(CONNECTION_PATH, { signal });
    if (response.status === 401) return null;
    const answered = response.ok ? connectionSchema.safeParse(await response.json().catch(() => null)) : null;
    return answered?.success ? answered.data.canSendValues : reachesServerSecurely(CONNECTION_PATH);
};

export async function readSecretConnection(deadlineMs: number): Promise<SecretConnection | null> {
    const route = captureSecretRoute();
    const controller = new AbortController();
    const canSendValues = await withDeadline(deadlineMs, judgeConnection(controller.signal), 'The secret connection read').catch(() => {
        controller.abort();
        return null;
    });
    return canSendValues === null ? null : { canSendValues, route };
}

const INSECURE_ROUTE_ERROR = 'This window reaches OpenChamber over plain HTTP from another computer, so the secret was not sent.';

const postSecret = (directory: string | undefined, action: Exclude<SecretAction, 'fields'>, body: string, valueRoute?: SecretRoute) => {
    const route = secretRoute(directory, action);
    const request: RuntimeFetchOptions = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, directory: route.directory };
    if (valueRoute) {
        request.isCurrentVisit = valueRoute;
        request.redirect = 'error';
    }
    return runtimeFetch(route.path, request);
};

type SecretAnswer = { sessionId: string; callId: string } & ({ value: string } | { values: Record<string, string>; remember: string[]; save: string[]; saveGlobally: string[]; saved: string[] } | { declined: true });

const carriesValue = (input: SecretAnswer) => 'value' in input || ('values' in input && Object.keys(input.values).length > 0);

export async function answerSecretRequest(input: SecretAnswer, directory: string | undefined, connection: SecretConnection | null): Promise<void> {
    const typed = carriesValue(input);
    if (typed && !connection?.canSendValues) throw new Error(INSECURE_ROUTE_ERROR);
    const response = await postSecret(directory, 'answer', JSON.stringify(input), typed ? connection?.route : undefined);
    if (response.ok) return;
    const payload = errorSchema.parse(await response.json().catch(() => null));
    throw new Error(payload.error || `The secret was not saved (${response.status})`);
}

const secretRunFieldsSchema = z.object({
    fields: z.array(z.string()),
    reused: z.array(z.string()),
    saved: z.array(z.string()).default([]),
    savedGlobally: z.array(z.string()).default([]),
    savedInBoth: z.array(z.string()).default([]),
    canSave: z.boolean().default(false),
    canSaveGlobally: z.boolean().default(false),
});

export type SecretRunFields = z.infer<typeof secretRunFieldsSchema>;

export type SecretCardRetry = 'unreachable' | 'signed-out';

export type SecretCardRead =
    | { kind: 'card'; card: SecretRunFields }
    | { kind: 'open' }
    | { kind: 'not-waiting' }
    | { kind: 'machine-only'; needsUpdate: boolean; retry: SecretCardRetry | null };

const machineCardSchema = z.object({ card: secretRunFieldsSchema.nullable() });
const refusalSchema = z.object({ code: z.string() }).catch({ code: '' });
const MACHINE_ONLY: SecretCardRead = { kind: 'machine-only', needsUpdate: false, retry: null };
const machineOnlyUntil = (retry: SecretCardRetry): SecretCardRead => ({ kind: 'machine-only', needsUpdate: false, retry });

export async function readSecretCardAnswer(response: Response, onMachine: boolean): Promise<SecretCardRead | null> {
    const body: unknown = await response.json().catch(() => null);
    if (!onMachine) {
        const parsed = response.ok ? secretRunFieldsSchema.safeParse(body) : null;
        return parsed?.success ? { kind: 'card', card: parsed.data } : null;
    }
    if (!response.ok) {
        if (response.status === 401) return machineOnlyUntil('signed-out');
        const code = refusalSchema.parse(body).code;
        if (code === 'not_waiting') return { kind: 'not-waiting' };
        if (code === 'machine_unreachable') return machineOnlyUntil('unreachable');
        return code === 'needs_update' ? { kind: 'machine-only', needsUpdate: true, retry: null } : MACHINE_ONLY;
    }
    const parsed = machineCardSchema.safeParse(body);
    if (!parsed.success) return MACHINE_ONLY;
    return parsed.data.card ? { kind: 'card', card: parsed.data.card } : { kind: 'open' };
}

const readCardAnswer = async (path: string, route: ReturnType<typeof secretRoute>, signal: AbortSignal): Promise<SecretCardRead | null> => {
    const fetched = runtimeFetch(path, { directory: route.directory, signal });
    if (!route.onMachine) return readSecretCardAnswer(await fetched, false);
    const response = await fetched.catch(() => null);
    return response ? readSecretCardAnswer(response, true) : machineOnlyUntil('unreachable');
};

export async function readSecretCard(
    input: { sessionId: string; callId: string },
    directory: string | undefined,
    deadlineMs: number,
): Promise<SecretCardRead | null> {
    const route = secretRoute(directory, 'fields');
    const query = new URLSearchParams({ sessionId: input.sessionId, callId: input.callId });
    const controller = new AbortController();
    return withDeadline(deadlineMs, readCardAnswer(`${route.path}?${query.toString()}`, route, controller.signal), 'The secret card read').catch((error: unknown) => {
        controller.abort();
        throw error;
    });
}

export async function forgetSavedSecret(
    input: { sessionId: string; callId: string; env: string },
    directory: string | undefined,
): Promise<SecretRunFields> {
    const response = await postSecret(directory, 'forget-saved', JSON.stringify(input));
    if (!response.ok) {
        const payload = errorSchema.parse(await response.json().catch(() => null));
        throw new Error(payload.error || `The saved secret was not forgotten (${response.status})`);
    }
    return secretRunFieldsSchema.parse(await response.json());
}
