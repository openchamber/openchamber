import { isChatActionUnavailable, useChatActionUnavailable } from '@/components/connection/connectionRecovery';
import React from 'react';

import { dispatchPageWaiting } from '@/components/chat/lib/scroll/timelineScrollIntent';
import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { ToolPart } from '@/lib/opencode/model';
import type { RequestedSecret, RequestedSecretRun } from '@/lib/opencode/tools';
import { useAwaitsAnswer } from '@/hooks/useAwaitsAnswer';
import { FIRST_READ_DEADLINE_MS, nextReadDeadline, useSecretConnection } from '@/hooks/useSecretConnection';
import { SideRelayError } from '@/lib/relay/side-relay';
import { sideRelayFailureText } from '@/lib/relay/side-relay-text';
import { answerSecretRequest, forgetSavedSecret, readSecretCard, type SecretCardRead, type SecretConnection, type SecretRunFields } from '@/lib/secretRequestAnswer';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { afterDelay } from '@/lib/timing/afterDelay';
import { useIsCallWaiting } from '@/sync/global-blocking-requests';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionDirectory } from '@/sync/sync-context';
import { useMachineNameOf } from '@/components/browser/previewPlaceHints';

import ToolPartRow from './ToolPart';

function SecretInput({ value, onChange, placeholder, ariaLabel, disabled, locked, enterKeyHint }: {
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    ariaLabel: string;
    disabled: boolean;
    locked: boolean;
    enterKeyHint?: 'next';
}) {
    const { t } = useI18n();
    const [revealed, setRevealed] = React.useState(false);
    const [hiddenOnLock, setHiddenOnLock] = React.useState(false);
    if (locked && revealed) {
        setRevealed(false);
        setHiddenOnLock(true);
    }
    if (!locked && hiddenOnLock) setHiddenOnLock(false);
    return (
        <div className="relative min-w-0 flex-1">
            <Input
                type={revealed ? 'text' : 'password'}
                value={value}
                onChange={(event) => {
                    if (!locked) onChange(event.target.value);
                }}
                placeholder={placeholder}
                aria-label={ariaLabel}
                autoComplete="one-time-code"
                enterKeyHint={enterKeyHint}
                data-1p-ignore
                data-lpignore="true"
                data-bwignore
                disabled={disabled}
                readOnly={locked && !hiddenOnLock}
                aria-disabled={locked || undefined}
                className={cn('w-full pe-9', locked && 'pointer-events-none cursor-not-allowed opacity-50')}
            />
            <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute inset-e-1 top-1/2 size-7 -translate-y-1/2"
                aria-label={t(revealed ? 'chat.secretRequest.hideSecret' : 'chat.secretRequest.showSecret')}
                aria-pressed={revealed}
                title={t(revealed ? 'chat.secretRequest.hideSecret' : 'chat.secretRequest.showSecret')}
                disabled={disabled || locked}
                onClick={() => setRevealed((current) => !current)}
            >
                <Icon name={revealed ? 'eye-off' : 'eye'} className="size-4" />
            </Button>
        </div>
    );
}

function useWaitingIntoView(waiting: boolean) {
    const blockRef = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        if (waiting) dispatchPageWaiting(blockRef.current);
    }, [waiting]);
    return blockRef;
}

function SecretCallRow({ part }: { part: ToolPart }) {
    const isMobile = useUIStore((state) => state.isMobile);
    const [expanded, setExpanded] = React.useState(false);
    const toggle = React.useCallback(() => setExpanded((current) => !current), []);
    return <ToolPartRow part={part} isExpanded={expanded} onToggle={toggle} isMobile={isMobile} animateTailText={false} />;
}

const mayTypeOn = (connection: SecretConnection | null) => connection?.canSendValues === true || connection?.relay?.kind === 'relay';

function ConnectionStatusLine({ connection }: { connection: SecretConnection | null }) {
    const { t } = useI18n();
    const refused = connection?.canSendValues === false && !mayTypeOn(connection) && connection.relay?.kind !== 'unknown';
    const noRelay = connection?.relay?.kind === 'none';
    return (
        <div data-secret-connection-status className="flex h-5 min-w-0 items-center typography-meta" style={{ color: 'var(--status-warning)' }}>
            {refused ? (
                <div className="flex min-w-0 items-center gap-1.5" style={{ animation: 'oc-fade-in-only 160ms ease-out' }}>
                    <Icon name="error-warning" className="size-3.5 shrink-0" />
                    <span className="min-w-0 truncate">{t(noRelay ? 'secrets.noRelay.short' : 'chat.secretRequest.insecureShort')}</span>
                    <SettingsInfoHint>{t(noRelay ? 'secrets.noRelay.note' : 'chat.secretRequest.insecureNote')}</SettingsInfoHint>
                </div>
            ) : null}
        </div>
    );
}

function MachineOnlyNote({ machine, needsUpdate }: { machine: string | null; needsUpdate: boolean }) {
    const { t } = useI18n();
    return (
        <div className="oc-tile p-4">
            <p>{t('chat.secretRequest.onMachine')}</p>
            {needsUpdate && machine ? <p className="mt-1 typography-meta text-muted-foreground">{t('chat.secretRequest.machineNeedsUpdate', { machine })}</p> : null}
        </div>
    );
}

const SECRET_FIELDS_RETRY_MS = 2_000;
const SECRET_FIELDS_RETRY_MAX_MS = 30_000;

const idleLoad = async () => undefined;
const idleApply = async (task: Promise<SecretRunFields>) => {
    await task;
};

function useSecretCardRead(part: ToolPart, directory: string | undefined, { enabled, listed, untilCard }: { enabled: boolean; listed: boolean; untilCard: boolean }) {
    const [read, setRead] = React.useState<SecretCardRead | null>(null);
    const loadRef = React.useRef<() => Promise<void>>(idleLoad);
    const applyRef = React.useRef<(task: Promise<SecretRunFields>) => Promise<void>>(idleApply);
    React.useEffect(() => {
        if (!enabled) return;
        let current = true;
        let generation = 0;
        let waits = 0;
        let deadline = FIRST_READ_DEADLINE_MS;
        let cancelRetry: () => void = () => undefined;
        const load = async () => {
            cancelRetry();
            const mine = ++generation;
            const next = await readSecretCard({ sessionId: part.sessionID, callId: part.callID }, directory, deadline).catch(() => null);
            if (!current || mine !== generation) return;
            deadline = nextReadDeadline(deadline, next !== null);
            if (next) setRead(next);
            const unannounced = next !== null && next.kind !== 'machine-only' && !listed;
            waits = next === null || unannounced ? waits + 1 : 0;
            const delay = waits > 0
                ? Math.min(SECRET_FIELDS_RETRY_MS * 2 ** (waits - 1), SECRET_FIELDS_RETRY_MAX_MS)
                : (next?.kind === 'not-waiting' || (untilCard && next?.kind === 'open') ? SECRET_FIELDS_RETRY_MS : null);
            if (delay !== null) cancelRetry = afterDelay(delay, () => void load());
        };
        const apply = async (task: Promise<SecretRunFields>) => {
            const mine = generation;
            const card = await task;
            if (current && mine === generation) setRead({ kind: 'card', card });
        };
        loadRef.current = load;
        applyRef.current = apply;
        void load();
        const unsubscribe = subscribeRuntimeEndpointChanged(() => {
            deadline = FIRST_READ_DEADLINE_MS;
            waits = 0;
            setRead((shown) => (shown?.kind === 'machine-only' ? null : shown));
            void load();
        });
        return () => {
            current = false;
            loadRef.current = idleLoad;
            applyRef.current = idleApply;
            cancelRetry();
            unsubscribe();
            if (listed) setRead(null);
        };
    }, [directory, part.callID, part.sessionID, enabled, listed, untilCard]);
    const refresh = React.useCallback(() => loadRef.current(), []);
    const applyCard = React.useCallback((task: Promise<SecretRunFields>) => applyRef.current(task), []);
    return { read, card: read?.kind === 'card' ? read.card : null, applyCard, refresh };
}

export function SecretRequestCard({ part, request }: { part: ToolPart; request: RequestedSecret }) {
    const { t } = useI18n();
    const offline = useChatActionUnavailable();
    const directory = useSessionDirectory(part.sessionID);
    const machine = useMachineNameOf(directory ?? '');
    const [value, setValue] = React.useState('');
    const [declining, setDeclining] = React.useState(false);
    const [saving, setSaving] = React.useState(false);
    const [sent, setSent] = React.useState(false);
    const answeredRef = React.useRef(false);
    const listed = useIsCallWaiting(part.sessionID, part.callID);
    const awaitsRef = useAwaitsAnswer(listed);
    const { read, refresh } = useSecretCardRead(part, directory, { enabled: machine !== null && !sent, listed, untilCard: false });
    const { connection, refreshConnection } = useSecretConnection(!sent);
    const typable = mayTypeOn(connection);

    const send = React.useCallback(async (answer: { value: string } | { declined: true }) => {
        if (isChatActionUnavailable()) return;
        const setInFlight = 'declined' in answer ? setDeclining : setSaving;
        setInFlight(true);
        try {
            await answerSecretRequest({ sessionId: part.sessionID, callId: part.callID, ...answer }, directory, connection);
            answeredRef.current = true;
            setValue('');
            setSent(true);
        } catch (error) {
            if (answeredRef.current || !awaitsRef.current) return;
            const relayFailure = error instanceof SideRelayError ? sideRelayFailureText(error, 'chat.secretRequest.saveFailed') : null;
            const message = relayFailure ? t(relayFailure.description) : error instanceof Error ? error.message : String(error);
            toast.error(t(relayFailure?.title ?? 'chat.secretRequest.saveFailed'), { description: message });
            void Promise.all([refreshConnection('value' in answer), machine ? refresh() : undefined]);
        } finally {
            setInFlight(false);
        }
    }, [awaitsRef, connection, directory, machine, part.callID, part.sessionID, refresh, refreshConnection, t]);

    const answerable = machine === null || read?.kind === 'open';
    const busy = saving || declining;
    const blockRef = useWaitingIntoView(!sent && (answerable || listed));
    if (sent) return <SecretCallRow part={part} />;
    if (read?.kind === 'machine-only') return <MachineOnlyNote machine={machine} needsUpdate={read.needsUpdate} />;
    if (!answerable && !listed) return <SecretCallRow part={part} />;

    return (
        <div ref={blockRef} className="oc-tile my-2 rounded-xl p-4" data-secret-request-status="waiting" data-waiting-page={part.id}>
            <div className="typography-ui-label font-semibold text-foreground">{request.label}</div>
            <p className="mt-1 whitespace-pre-wrap break-words typography-markdown text-muted-foreground">{request.reason}</p>
            <form
                className="mt-3 flex items-center gap-2"
                onSubmit={(event) => {
                    event.preventDefault();
                    if (value.trim() && !busy && typable && answerable) void send({ value });
                }}
            >
                <SecretInput
                    value={value}
                    onChange={setValue}
                    placeholder={request.placeholder ?? t('chat.secretRequest.placeholder')}
                    ariaLabel={t('chat.secretRequest.inputLabel')}
                    disabled={busy}
                    locked={!typable || !answerable}
                />
                <Button type="submit" disabled={busy || offline || !typable || !answerable || !value.trim()} aria-busy={saving}><ButtonFeedback state={saving ? 'pending' : null}>{t('chat.secretRequest.save')}</ButtonFeedback></Button>
            </form>
            <div className="mt-2 flex items-center gap-1.5 typography-meta text-muted-foreground">
                <Icon name="shield-check" className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1">{machine ? t('chat.secretRequest.privacyOnMachine', { machine }) : t('chat.secretRequest.privacy')}</span>
                <Button type="button" variant="ghost" size="sm" disabled={declining || offline} aria-busy={declining} onClick={() => void send({ declined: true })}>
                    <ButtonFeedback state={declining ? 'pending' : null}>{t('chat.secretRequest.decline')}</ButtonFeedback>
                </Button>
            </div>
            <div className="mt-2"><ConnectionStatusLine connection={connection} /></div>
            {offline ? <p className="typography-meta text-muted-foreground">{t('connection.unavailable.reconnectToSubmit')}</p> : null}
        </div>
    );
}

type SentRun = 'running' | 'declined';

const SECRET_KEEP_LABEL_KEYS = {
    once: 'chat.secretRun.keepOnce',
    chat: 'chat.secretRun.remember',
    project: 'chat.secretRun.save',
    global: 'chat.secretRun.saveGlobally',
} as const;

type SecretKeep = keyof typeof SECRET_KEEP_LABEL_KEYS;

const SECRET_KEEP_OPTIONS: SecretKeep[] = ['once', 'chat', 'project', 'global'];

export function SecretRunCard({ part, run }: { part: ToolPart; run: RequestedSecretRun }) {
    const { t } = useI18n();
    const offline = useChatActionUnavailable();
    const directory = useSessionDirectory(part.sessionID);
    const [values, setValues] = React.useState<Record<string, string>>({});
    const [keep, setKeep] = React.useState<Record<string, SecretKeep>>({});
    const [declining, setDeclining] = React.useState(false);
    const [running, setRunning] = React.useState(false);
    const [forgetting, setForgetting] = React.useState<string | null>(null);
    const [sent, setSent] = React.useState<SentRun | null>(null);
    const answeredRef = React.useRef(false);
    const valueOf = (env: string) => (Object.hasOwn(values, env) ? values[env] : undefined) ?? '';
    const keepOf = (env: string): SecretKeep => (Object.hasOwn(keep, env) ? keep[env] : undefined) ?? 'once';
    const listed = useIsCallWaiting(part.sessionID, part.callID);
    const awaitsRef = useAwaitsAnswer(listed);
    const waiting = listed && sent === null;
    const machine = useMachineNameOf(directory ?? '');
    const { read, card, applyCard, refresh } = useSecretCardRead(part, directory, { enabled: waiting, listed: waiting, untilCard: true });
    const { connection, refreshConnection } = useSecretConnection(waiting);
    const typable = mayTypeOn(connection);

    const asking = waiting && card !== null && (card.fields.length > 0 || card.saved.length > 0);
    const pending = waiting && card === null;
    const acting = running || declining || forgetting !== null;
    const blockRef = useWaitingIntoView(asking || pending);
    const asked = React.useMemo(
        () => (asking && card ? run.fields.filter((field) => card.fields.includes(field.env) && !card.saved.includes(field.env)) : []),
        [asking, card, run.fields],
    );
    const complete = asking && (asked.length === 0 || typable) && asked.every((field) => valueOf(field.env).trim());
    const keepOptions = SECRET_KEEP_OPTIONS.filter((option) => (option !== 'project' || card?.canSave) && (option !== 'global' || card?.canSaveGlobally));
    const storing = asked.some((field) => {
        const option = keepOf(field.env);
        return (option === 'project' || option === 'global') && keepOptions.includes(option);
    });

    const forget = React.useCallback(async (env: string) => {
        if (isChatActionUnavailable()) return;
        setForgetting(env);
        try {
            await applyCard(forgetSavedSecret({ sessionId: part.sessionID, callId: part.callID, env }, directory));
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            toast.error(t('chat.secretRun.forgetFailed'), { description: message });
            void refresh();
        } finally {
            setForgetting(null);
        }
    }, [applyCard, directory, part.callID, part.sessionID, refresh, t]);

    const send = React.useCallback(async (answer: { values: Record<string, string>; remember: string[]; save: string[]; saveGlobally: string[]; saved: string[] } | { declined: true }, outcome: SentRun) => {
        if (isChatActionUnavailable()) return;
        const setInFlight = outcome === 'declined' ? setDeclining : setRunning;
        setInFlight(true);
        try {
            await answerSecretRequest({ sessionId: part.sessionID, callId: part.callID, ...answer }, directory, connection);
            answeredRef.current = true;
            setValues({});
            setSent(outcome);
        } catch (error) {
            if (answeredRef.current || !awaitsRef.current) return;
            const relayFailure = error instanceof SideRelayError ? sideRelayFailureText(error, 'chat.secretRun.sendFailed') : null;
            const message = relayFailure ? t(relayFailure.description) : error instanceof Error ? error.message : String(error);
            toast.error(t(relayFailure?.title ?? 'chat.secretRun.sendFailed'), { description: message });
            void Promise.all([refresh(), refreshConnection('values' in answer && Object.keys(answer.values).length > 0)]);
        } finally {
            setInFlight(false);
        }
    }, [awaitsRef, connection, directory, part.callID, part.sessionID, refresh, refreshConnection, t]);

    if (waiting && read?.kind === 'machine-only') return <MachineOnlyNote machine={machine} needsUpdate={read.needsUpdate} />;
    if (!asking && !pending) {
        if (waiting) return null;
        return <SecretCallRow part={part} />;
    }

    const reusedLabels = run.fields.filter((field) => card?.reused.includes(field.env)).map((field) => field.label);
    const missing = (field?: RequestedSecretRun['fields'][number]) => asked.find((other) => other !== field && !valueOf(other.env).trim());
    const submit = (event?: React.FormEvent) => {
        event?.preventDefault();
        if (running) return;
        const next = missing();
        if (next) {
            [...(blockRef.current?.querySelectorAll('form') ?? [])].find((form) => form.dataset.secretField === next.env)?.querySelector('input')?.focus();
            return;
        }
        if (!complete) return;
        const submitted = Object.fromEntries(asked.map((field) => [field.env, valueOf(field.env)]));
        const chosen = (option: SecretKeep) => asked.filter((field) => keepOf(field.env) === option && keepOptions.includes(option)).map((field) => field.env);
        void send({ values: submitted, remember: chosen('chat'), save: chosen('project'), saveGlobally: chosen('global'), saved: card?.saved ?? [] }, 'running');
    };
    return (
        <div ref={blockRef} className="oc-tile my-2 rounded-xl p-4" data-secret-request-status="waiting" data-waiting-page={part.id}>
            <div className="typography-ui-label font-semibold text-foreground">{t('chat.secretRun.title', { program: run.program })}</div>
            <p className="mt-1 whitespace-pre-wrap break-words typography-markdown text-muted-foreground">{run.reason}</p>
            <pre
                className="typography-code oc-tile-inset mt-3 max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-lg px-2 py-1.5 font-mono text-foreground"
                aria-label={t('chat.secretRun.commandLabel')}
            >
                {run.command}
            </pre>
            <div className="mt-3 flex flex-col gap-3">
                {run.fields.map((field) => {
                    const isSaved = card?.saved.includes(field.env) === true;
                    if (!isSaved && !asked.includes(field) && !pending) return null;
                    return (
                        <div key={field.env} className="flex flex-col gap-1.5">
                            <div className="flex items-baseline justify-between gap-2">
                                <span className="min-w-0 typography-ui-label text-foreground">{field.label}</span>
                                <span className="shrink-0 font-mono typography-meta text-muted-foreground">{field.env}</span>
                            </div>
                            {isSaved ? (
                                <div className="flex items-center gap-1.5 typography-meta text-muted-foreground">
                                    <Icon name="lock" className="size-3.5 shrink-0" />
                                    <span className="min-w-0 flex-1">{t(card?.savedGlobally.includes(field.env) ? 'chat.secretRun.savedGlobally' : 'chat.secretRun.savedForProject')}</span>
                                    <Button type="button" variant="ghost" size="sm" disabled={acting || offline} aria-busy={forgetting === field.env} onClick={() => void forget(field.env)}>
                                        <ButtonFeedback state={forgetting === field.env ? 'pending' : null}>{t('chat.secretRun.forgetSaved')}</ButtonFeedback>
                                    </Button>
                                </div>
                            ) : (
                                <>
                                    <form className="flex" data-secret-field={field.env} onSubmit={submit}>
                                        <SecretInput
                                            value={valueOf(field.env)}
                                            onChange={(value) => setValues((current) => ({ ...current, [field.env]: value }))}
                                            placeholder={field.placeholder ?? t('chat.secretRequest.placeholder')}
                                            ariaLabel={field.label}
                                            disabled={acting}
                                            locked={!typable || pending}
                                            enterKeyHint={missing(field) ? 'next' : undefined}
                                        />
                                    </form>
                                    <Select<SecretKeep>
                                        value={keepOf(field.env)}
                                        onValueChange={(value) => setKeep((current) => ({ ...current, [field.env]: value }))}
                                        disabled={acting || !typable || pending}
                                    >
                                        <SelectTrigger aria-label={t('chat.secretRun.keepLabel')} className="h-7 w-fit px-2 typography-meta text-muted-foreground">
                                            <SelectValue>{t(SECRET_KEEP_LABEL_KEYS[keepOf(field.env)])}</SelectValue>
                                        </SelectTrigger>
                                        <SelectContent>
                                            {keepOptions.map((option) => (
                                                <SelectItem key={option} value={option}>{t(SECRET_KEEP_LABEL_KEYS[option])}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </>
                            )}
                        </div>
                    );
                })}
                {reusedLabels.length > 0 ? (
                    <div className="typography-meta text-muted-foreground">{t('chat.secretRun.reused', { labels: reusedLabels.join(', ') })}</div>
                ) : null}
                <div className="flex items-center gap-1.5 typography-meta text-muted-foreground">
                    {storing ? (
                        <>
                            <Icon name="error-warning" className="size-3.5 shrink-0" style={{ color: 'var(--status-warning)' }} />
                            <span className="min-w-0 flex-1" style={{ color: 'var(--status-warning)' }}>
                                {machine ? t('chat.secretRun.storedWarningOnMachine', { machine }) : t('chat.secretRun.storedWarning')}
                            </span>
                        </>
                    ) : (
                        <>
                            <Icon name="shield-check" className="size-3.5 shrink-0" />
                            <span className="min-w-0 flex-1">{machine ? t('chat.secretRun.privacyOnMachine', { machine }) : t('chat.secretRun.privacy')}</span>
                        </>
                    )}
                    {offline ? <span className="typography-meta text-muted-foreground">{t('connection.unavailable.reconnectToSubmit')}</span> : null}
                    <Button type="button" variant="ghost" size="sm" disabled={declining || offline} aria-busy={declining} onClick={() => void send({ declined: true }, 'declined')}>
                        <ButtonFeedback state={declining ? 'pending' : null}>{t('chat.secretRequest.decline')}</ButtonFeedback>
                    </Button>
                    <Button type="button" size="sm" disabled={running || offline || !complete} aria-busy={running} onClick={() => submit()}><ButtonFeedback state={running ? 'pending' : null}>{t('chat.secretRun.submit')}</ButtonFeedback></Button>
                </div>
                <ConnectionStatusLine connection={asked.length > 0 ? connection : null} />
            </div>
        </div>
    );
}

export function SecretForgetCard({ part }: { part: ToolPart }) {
    const { t } = useI18n();
    const offline = useChatActionUnavailable();
    const directory = useSessionDirectory(part.sessionID);
    const [keeping, setKeeping] = React.useState(false);
    const [confirming, setConfirming] = React.useState(false);
    const [sent, setSent] = React.useState(false);
    const answeredRef = React.useRef(false);
    const waiting = useIsCallWaiting(part.sessionID, part.callID) && !sent;
    const machine = useMachineNameOf(directory ?? '');
    const { read, card, refresh } = useSecretCardRead(part, directory, { enabled: waiting, listed: waiting, untilCard: true });
    const asking = waiting && card !== null && card.saved.length > 0;
    const pending = waiting && card === null;
    const blockRef = useWaitingIntoView(asking || pending);

    const send = React.useCallback(async (answer: { values: Record<string, string>; remember: string[]; save: string[]; saveGlobally: string[]; saved: string[] } | { declined: true }) => {
        if (isChatActionUnavailable()) return;
        const setInFlight = 'declined' in answer ? setKeeping : setConfirming;
        setInFlight(true);
        try {
            await answerSecretRequest({ sessionId: part.sessionID, callId: part.callID, ...answer }, directory, null);
            answeredRef.current = true;
            setSent(true);
        } catch (error) {
            if (answeredRef.current) return;
            const message = error instanceof Error ? error.message : String(error);
            toast.error(t('chat.secretForget.failed'), { description: message });
            void refresh();
        } finally {
            setInFlight(false);
        }
    }, [directory, part.callID, part.sessionID, refresh, t]);

    if (waiting && read?.kind === 'machine-only') return <MachineOnlyNote machine={machine} needsUpdate={read.needsUpdate} />;
    if (!asking && !pending) {
        if (waiting) return null;
        return <SecretCallRow part={part} />;
    }

    return (
        <div ref={blockRef} className="oc-tile my-2 rounded-xl p-4" data-secret-request-status="waiting" data-waiting-page={part.id}>
            <div className="typography-ui-label font-semibold text-foreground">{machine ? t('chat.secretForget.titleOnMachine', { machine }) : t('chat.secretForget.title')}</div>
            <p className="mt-1 typography-markdown text-muted-foreground">{t('chat.secretForget.description')}</p>
            <ul className="mt-3 flex flex-col gap-1">
                {card ? null : <li aria-hidden className="flex items-center font-mono typography-meta">{'\u00a0'}</li>}
                {card?.saved.map((env) => (
                    <li key={env} className="flex items-center gap-1.5 font-mono typography-meta text-foreground">
                        <Icon name="lock" className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 break-all">{env}</span>
                        <span className="ms-auto shrink-0 font-sans text-muted-foreground">
                            {t(card.savedInBoth.includes(env) ? 'chat.secretRun.savedInBoth' : card.savedGlobally.includes(env) ? 'chat.secretRun.savedGlobally' : 'chat.secretRun.savedForProject')}
                        </span>
                    </li>
                ))}
            </ul>
            <div className="mt-3 flex items-center justify-end gap-1.5">
                {offline ? <span className="typography-meta text-muted-foreground">{t('connection.unavailable.reconnectToSubmit')}</span> : null}
                <Button type="button" variant="ghost" size="sm" disabled={keeping || offline} aria-busy={keeping} onClick={() => void send({ declined: true })}>
                    <ButtonFeedback state={keeping ? 'pending' : null}>{t('chat.secretForget.keep')}</ButtonFeedback>
                </Button>
                <Button type="button" variant="destructive-confirm" size="sm" disabled={confirming || offline || !card} aria-busy={confirming} onClick={() => {
                    if (card) void send({ values: {}, remember: [], save: [], saveGlobally: [], saved: card.saved });
                }}>
                    <ButtonFeedback state={confirming ? 'pending' : null}>{t('chat.secretForget.confirm')}</ButtonFeedback>
                </Button>
            </div>
        </div>
    );
}
