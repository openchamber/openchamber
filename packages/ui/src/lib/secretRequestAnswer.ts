import { z } from 'zod';

import { captureSecretRoute, type SecretRoute } from './environmentApi';
import { nodeIdOfLocation } from './locations/location';
import { getActiveRelayTunnel } from './relay/runtime-tunnel';
import { buildRuntimeFetchUrl, runtimeFetch, type RuntimeFetchOptions } from './runtime-fetch';
import { getRuntimeUrlResolver } from './runtime-url';
import { withDeadline } from './timing/withDeadline';

const refusalSchema = z.object({ error: z.string().catch(''), code: z.string().catch('') }).catch({ error: '', code: '' });
type Refusal = z.infer<typeof refusalSchema>;

const readText = (response: Response): Promise<string | null> => response.text().catch(() => null);
const parseText = <T>(schema: z.ZodType<T>, text: string): T | null => {
    try {
        const parsed = schema.safeParse(JSON.parse(text));
        return parsed.success ? parsed.data : null;
    } catch {
        return null;
    }
};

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

type RouteKey = { resolver: object; relay: object };
const DIRECT = {};
const verdicts = new WeakMap<object, WeakMap<object, boolean>>();
const currentRouteKey = (): RouteKey => ({ resolver: getRuntimeUrlResolver(), relay: getActiveRelayTunnel() ?? DIRECT });
const verdictOn = ({ resolver, relay }: RouteKey) => verdicts.get(resolver)?.get(relay);
const recordVerdict = ({ resolver, relay }: RouteKey, canSendValues: boolean) => {
    verdicts.set(resolver, (verdicts.get(resolver) ?? new WeakMap<object, boolean>()).set(relay, canSendValues));
};

export const rememberedRefusal = (): SecretConnection | null =>
    verdictOn(currentRouteKey()) === false ? { canSendValues: false, judged: true, route: captureSecretRoute() } : null;

const judgeConnection = async (signal: AbortSignal): Promise<Omit<SecretConnection, 'route'> | null> => {
    const response = await runtimeFetch(CONNECTION_PATH, { signal });
    if (!response.ok && response.status !== 404) return null;
    const text = response.ok ? await readText(response) : '';
    if (text === null) return null;
    const answered = parseText(connectionSchema, text);
    return answered ? { canSendValues: answered.canSendValues, judged: true } : { canSendValues: reachesServerSecurely(CONNECTION_PATH), judged: false };
};

export async function readSecretConnection(deadlineMs: number): Promise<SecretConnection | null> {
    const route = captureSecretRoute();
    const key = currentRouteKey();
    const controller = new AbortController();
    const answer = await withDeadline(deadlineMs, judgeConnection(controller.signal), 'The secret connection read').catch(() => {
        controller.abort();
        return null;
    });
    if (!answer) return null;
    if (answer.judged) recordVerdict(key, answer.canSendValues);
    const remembered = verdictOn(key);
    return remembered === undefined ? { ...answer, route } : { canSendValues: remembered, judged: true, route };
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

const readRefusal = async (response: Response): Promise<Refusal> => refusalSchema.parse(await response.json().catch(() => null));
const failure = (status: number, refusal: Refusal, fallback: string) => new Error(refusal.error || `${fallback} (${status})`);

type SecretAnswer = { sessionId: string; callId: string } & ({ value: string } | { values: Record<string, string>; remember: string[]; save: string[]; saveGlobally: string[]; saved: string[] } | { declined: true });

const answeredSchema = z.object({ status: z.enum(['saved', 'declined', 'submitted']) });

const carriesValue = (input: SecretAnswer) => 'value' in input || ('values' in input && Object.keys(input.values).length > 0);

export async function answerSecretRequest(input: SecretAnswer, directory: string | undefined, connection: SecretConnection | null): Promise<void> {
    const typed = carriesValue(input);
    const key = currentRouteKey();
    if (typed && (!connection?.canSendValues || verdictOn(key) === false)) throw new Error(INSECURE_ROUTE_ERROR);
    await postSecret(directory, 'answer', JSON.stringify(input), async (response) => {
        if (response.ok) {
            if (parseText(answeredSchema, (await readText(response)) ?? '')) return;
            throw new Error(`The secret was not saved (${response.status})`);
        }
        const refusal = await readRefusal(response);
        if (response.status === 403 && refusal.code === 'insecure_connection') recordVerdict(key, false);
        throw failure(response.status, refusal, 'The secret was not saved');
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
const MACHINE_REFUSALS = new Set([403, 404, 409]);

export async function readSecretCardAnswer(response: Response, onMachine: boolean): Promise<SecretCardRead | null> {
    const text = await readText(response);
    if (text === null) return null;
    if (!onMachine) {
        const card = response.ok ? parseText(secretRunFieldsSchema, text) : null;
        return card ? { kind: 'card', card } : null;
    }
    if (response.ok) {
        const reply = parseText(machineCardSchema, text);
        if (!reply) return null;
        return reply.card ? { kind: 'card', card: reply.card } : { kind: 'open' };
    }
    if (!MACHINE_REFUSALS.has(response.status)) return null;
    const code = parseText(refusalSchema, text)?.code;
    if (code === 'not_waiting') return { kind: 'not-waiting' };
    return { kind: 'machine-only', needsUpdate: code === 'needs_update' };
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
        if (!response.ok) throw failure(response.status, await readRefusal(response), 'The saved secret was not forgotten');
        return secretRunFieldsSchema.parse(await response.json());
    });
}
