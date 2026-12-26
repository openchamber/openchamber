import { z } from 'zod';

import { captureSecretRoute, type SecretRoute } from './environmentApi';
import { nodeIdOfLocation } from './locations/location';
import { getActiveRelayTunnel } from './relay/runtime-tunnel';
import { findSideRelay, sendOverSideRelay, type SideRelay } from './relay/side-relay';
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

export type SecretConnection = { canSendValues: boolean; route: SecretRoute; judged: boolean; relay?: SideRelay | null };

type RouteKey = { resolver: object; relay: object };
const DIRECT = {};
type Verdict = Pick<SecretConnection, 'canSendValues' | 'relay'>;
const verdicts = new WeakMap<object, WeakMap<object, Verdict>>();
const currentRouteKey = (): RouteKey => ({ resolver: getRuntimeUrlResolver(), relay: getActiveRelayTunnel() ?? DIRECT });
const verdictOn = ({ resolver, relay }: RouteKey) => verdicts.get(resolver)?.get(relay);
const recordVerdict = ({ resolver, relay }: RouteKey, verdict: Verdict) => {
    verdicts.set(resolver, (verdicts.get(resolver) ?? new WeakMap<object, Verdict>()).set(relay, verdict));
};

export const rememberedRefusal = (): SecretConnection | null => {
    const verdict = verdictOn(currentRouteKey());
    return verdict?.canSendValues === false ? { ...verdict, judged: true, route: captureSecretRoute() } : null;
};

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
    const judged = answer.judged || verdictOn(key) !== undefined;
    const canSendValues = answer.judged ? answer.canSendValues : verdictOn(key)?.canSendValues ?? answer.canSendValues;
    const verdict = { canSendValues, relay: canSendValues ? null : await findSideRelay() };
    if (judged) recordVerdict(key, verdict);
    if (verdict.relay?.kind === 'unknown') return null;
    return { ...verdict, judged, route };
}

const INSECURE_ROUTE_ERROR = 'This window reaches OpenChamber over plain HTTP from another computer, so the secret was not sent.';

const WRITE_DEADLINE_MS = 64_000;

const JSON_HEADERS = { 'Content-Type': 'application/json' };

const postSecretOverRelay = async (directory: string | undefined, body: string, relay: Extract<SideRelay, { kind: 'relay' }>): Promise<Response> => {
    const route = secretRoute(directory, 'answer');
    return sendOverSideRelay(relay, route.path, { method: 'POST', headers: JSON_HEADERS, body, directory: route.directory }, WRITE_DEADLINE_MS);
};

const postSecret = async <T>(directory: string | undefined, action: Exclude<SecretAction, 'fields'>, body: string, read: (response: Response) => Promise<T>, valueRoute?: SecretRoute): Promise<T> => {
    const route = secretRoute(directory, action);
    const controller = new AbortController();
    const request: RuntimeFetchOptions = { method: 'POST', headers: JSON_HEADERS, body, directory: route.directory, signal: controller.signal };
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
    const relay = typed && connection?.canSendValues === false && connection.relay?.kind === 'relay' ? connection.relay : null;
    if (typed && !relay && (!connection?.canSendValues || verdictOn(key)?.canSendValues === false)) throw new Error(INSECURE_ROUTE_ERROR);
    const readAnswer = async (response: Response) => {
        if (response.ok) {
            if (parseText(answeredSchema, (await readText(response)) ?? '')) return;
            throw new Error(`The secret was not saved (${response.status})`);
        }
        const refusal = await readRefusal(response);
        if (!relay && response.status === 403 && refusal.code === 'insecure_connection') recordVerdict(key, { canSendValues: false, relay: await findSideRelay() });
        throw failure(response.status, refusal, 'The secret was not saved');
    };
    const body = JSON.stringify(input);
    if (relay) return readAnswer(await postSecretOverRelay(directory, body, relay));
    await postSecret(directory, 'answer', body, readAnswer, typed ? connection?.route : undefined);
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
