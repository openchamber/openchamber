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

export type SecretConnection = { canSendValues: boolean; route: SecretRoute; judged: boolean };

const judgeConnection = async (signal: AbortSignal): Promise<Omit<SecretConnection, 'route'> | null> => {
    const response = await runtimeFetch(CONNECTION_PATH, { signal });
    if (!response.ok && response.status !== 404) return null;
    const answered = response.ok ? connectionSchema.safeParse(await response.json().catch(() => null)) : null;
    return answered?.success ? { canSendValues: answered.data.canSendValues, judged: true } : { canSendValues: reachesServerSecurely(CONNECTION_PATH), judged: false };
};

export async function readSecretConnection(deadlineMs: number): Promise<SecretConnection | null> {
    const route = captureSecretRoute();
    const controller = new AbortController();
    const verdict = await withDeadline(deadlineMs, judgeConnection(controller.signal), 'The secret connection read').catch(() => {
        controller.abort();
        return null;
    });
    return verdict && { ...verdict, route };
}

const INSECURE_ROUTE_ERROR = 'This window reaches OpenChamber over plain HTTP from another computer, so the secret was not sent.';

const WRITE_DEADLINE_MS = 64_000;

const postSecret = async <T>(directory: string | undefined, action: Exclude<SecretAction, 'fields'>, body: string, read: (response: Response) => Promise<T>, valueRoute?: SecretRoute): Promise<T> => {
    const route = secretRoute(directory, action);
    const controller = new AbortController();
    const request: RuntimeFetchOptions = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, directory: route.directory, signal: controller.signal };
    if (valueRoute) {
        request.isCurrentVisit = valueRoute;
        request.redirect = 'error';
    }
    try {
        return await withDeadline(WRITE_DEADLINE_MS, runtimeFetch(route.path, request).then(read), `The secret ${action}`);
    } finally {
        controller.abort();
    }
};

const failure = async (response: Response, fallback: string) => new Error(errorSchema.parse(await response.json().catch(() => null)).error || `${fallback} (${response.status})`);

type SecretAnswer = { sessionId: string; callId: string } & ({ value: string } | { values: Record<string, string>; remember: string[]; save: string[]; saveGlobally: string[]; saved: string[] } | { declined: true });

const carriesValue = (input: SecretAnswer) => 'value' in input || ('values' in input && Object.keys(input.values).length > 0);

export async function answerSecretRequest(input: SecretAnswer, directory: string | undefined, connection: SecretConnection | null): Promise<void> {
    const typed = carriesValue(input);
    if (typed && !connection?.canSendValues) throw new Error(INSECURE_ROUTE_ERROR);
    await postSecret(directory, 'answer', JSON.stringify(input), async (response) => {
        if (!response.ok) throw await failure(response, 'The secret was not saved');
    }, typed ? connection?.route : undefined);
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

export type SecretCardRead =
    | { kind: 'card'; card: SecretRunFields }
    | { kind: 'open' }
    | { kind: 'not-waiting' }
    | { kind: 'machine-only'; needsUpdate: boolean };

const machineCardSchema = z.object({ card: secretRunFieldsSchema.nullable() });
const refusalSchema = z.object({ code: z.string() }).catch({ code: '' });
const MACHINE_ONLY: SecretCardRead = { kind: 'machine-only', needsUpdate: false };
const readFailed = (status: number) => status === 401 || status === 408 || status === 429 || status >= 500;

export async function readSecretCardAnswer(response: Response, onMachine: boolean): Promise<SecretCardRead | null> {
    const body: unknown = await response.json().catch(() => null);
    if (!onMachine) {
        const parsed = response.ok ? secretRunFieldsSchema.safeParse(body) : null;
        return parsed?.success ? { kind: 'card', card: parsed.data } : null;
    }
    if (!response.ok) {
        if (readFailed(response.status)) return null;
        const code = refusalSchema.parse(body).code;
        if (code === 'not_waiting') return { kind: 'not-waiting' };
        return code === 'needs_update' ? { kind: 'machine-only', needsUpdate: true } : MACHINE_ONLY;
    }
    const parsed = machineCardSchema.safeParse(body);
    if (!parsed.success) return MACHINE_ONLY;
    return parsed.data.card ? { kind: 'card', card: parsed.data.card } : { kind: 'open' };
}

const readCardAnswer = async (path: string, route: ReturnType<typeof secretRoute>, signal: AbortSignal): Promise<SecretCardRead | null> =>
    readSecretCardAnswer(await runtimeFetch(path, { directory: route.directory, signal }), route.onMachine);

export async function readSecretCard(
    input: { sessionId: string; callId: string },
    directory: string | undefined,
    deadlineMs: number,
): Promise<SecretCardRead | null> {
    const route = secretRoute(directory, 'fields');
    const query = new URLSearchParams({ sessionId: input.sessionId, callId: input.callId });
    const controller = new AbortController();
    try {
        return await withDeadline(deadlineMs, readCardAnswer(`${route.path}?${query.toString()}`, route, controller.signal), 'The secret card read');
    } finally {
        controller.abort();
    }
}

export async function forgetSavedSecret(
    input: { sessionId: string; callId: string; env: string },
    directory: string | undefined,
): Promise<SecretRunFields> {
    return postSecret(directory, 'forget-saved', JSON.stringify(input), async (response) => {
        if (!response.ok) throw await failure(response, 'The saved secret was not forgotten');
        return secretRunFieldsSchema.parse(await response.json());
    });
}
