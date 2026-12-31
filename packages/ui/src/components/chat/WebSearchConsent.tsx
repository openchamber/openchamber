import React from 'react';
import { isChatActionUnavailable, useChatActionUnavailable } from '@/components/connection/connectionRecovery';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import type { FormRequest } from '@/lib/opencode/model';
import type { WebSearchConsent, WebSearchConsentOption } from '@/lib/opencode/websearch';
import * as sessionActions from '@/sync/session-actions';
import { agentUnavailableFrom, connectionLostMessage, isFormRequestNotFoundError } from '@/sync/form-request-error';
import { ComposerFloatingPanel } from './composer/ui/ComposerFloatingPanel';
import { ActivityDisclosure } from './composer/ui/activityDisclosure';
import { useRequestReveal } from '@/sync/request-reveal';
import { useIsRequestFromSubagent } from './requestSource';


type ChoiceValue = 'allow' | 'choose' | 'disable';

const isChoiceValue = (value: string): value is ChoiceValue =>
    value === 'allow' || value === 'choose' || value === 'disable';

const CHOICE_LABEL_KEYS = {
    allow: 'chat.webSearchConsent.allow',
    choose: 'chat.webSearchConsent.choose',
    disable: 'chat.webSearchConsent.disable',
} as const;

const CHOICE_VARIANTS = {
    allow: 'default',
    choose: 'outline',
    disable: 'ghost',
} as const;

const DISMISS = '\u0000dismiss';

function useConsentReply(form: FormRequest, consent: WebSearchConsent) {
    const { t } = useI18n();
    const [pending, setPending] = React.useState<string | null>(null);
    const pendingRef = React.useRef(false);

    const answer = React.useCallback(async (value: string) => {
        if (pendingRef.current || isChatActionUnavailable()) return;
        pendingRef.current = true;
        setPending(value);
        try {
            await sessionActions.replyToForm(form.sessionID, form.id, { [consent.fieldKey]: value });
        } catch (error) {
            if (isFormRequestNotFoundError(error)) return;
            const unavailableAgent = agentUnavailableFrom(error instanceof Error ? error : null);
            if (unavailableAgent) {
                toast.error(t('chat.chatInput.toast.agentUnavailable', { agent: unavailableAgent }));
                return;
            }
            const connectionLost = connectionLostMessage(error instanceof Error ? error : null, t);
            if (connectionLost) {
                toast.error(connectionLost);
                return;
            }
            toast.error(t('chat.formCard.submitFailed'), { description: t('chat.formCard.tryAgain') });
        } finally {
            pendingRef.current = false;
            setPending(null);
        }
    }, [consent.fieldKey, form.id, form.sessionID, t]);

    const dismiss = React.useCallback(async () => {
        if (pendingRef.current || isChatActionUnavailable()) return;
        pendingRef.current = true;
        setPending(DISMISS);
        try {
            await sessionActions.cancelForm(form.sessionID, form.id);
        } catch (error) {
            if (isFormRequestNotFoundError(error)) return;
            const connectionLost = connectionLostMessage(error instanceof Error ? error : null, t);
            if (connectionLost) {
                toast.error(connectionLost);
                return;
            }
            toast.error(t('chat.formCard.cancelFailed'), { description: t('chat.formCard.tryAgain') });
        } finally {
            pendingRef.current = false;
            setPending(null);
        }
    }, [form.id, form.sessionID, t]);

    return { pending, answer, dismiss };
}

const ConsentBody: React.FC<{
    consent: WebSearchConsent;
    pending: string | null;
    onAnswer: (value: string) => void;
    onDismiss: () => void;
}> = ({ consent, pending, onAnswer, onDismiss }) => {
    const { t } = useI18n();
    const offline = useChatActionUnavailable();
    const disabled = pending !== null || offline;

    const renderOption = (option: WebSearchConsentOption) => {
        if (consent.step === 'choice' && isChoiceValue(option.value)) {
            return (
                <Button
                    key={option.value}
                    variant={CHOICE_VARIANTS[option.value]}
                    size="sm"
                    disabled={disabled}
                    aria-busy={pending === option.value}
                    onClick={() => onAnswer(option.value)}
                >
                    <ButtonFeedback state={pending === option.value ? 'pending' : null}>{t(CHOICE_LABEL_KEYS[option.value])}</ButtonFeedback>
                </Button>
            );
        }
        return (
            <Button key={option.value} variant="outline" size="sm" disabled={disabled} aria-busy={pending === option.value} onClick={() => onAnswer(option.value)}>
                <ButtonFeedback state={pending === option.value ? 'pending' : null}>{option.label}</ButtonFeedback>
            </Button>
        );
    };

    return (
        <div className="space-y-2 px-3 pb-2 pt-1">
            <p className="typography-meta text-muted-foreground">
                {consent.step === 'choice' ? t('chat.webSearchConsent.explanation') : t('chat.webSearchConsent.providerExplanation')}
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
                {consent.options.map(renderOption)}
                <Button variant="ghost" size="sm" disabled={disabled} aria-busy={pending === DISMISS} onClick={onDismiss}>
                    <ButtonFeedback state={pending === DISMISS ? 'pending' : null}>{t('chat.webSearchConsent.notNow')}</ButtonFeedback>
                </Button>
                {offline ? <span className="typography-meta text-muted-foreground">{t('connection.unavailable.reconnectToSubmit')}</span> : null}
            </div>
            <p className="typography-micro text-muted-foreground">{t('chat.webSearchConsent.settingsHint')}</p>
        </div>
    );
};

const consentTitle = (consent: WebSearchConsent, t: ReturnType<typeof useI18n>['t']): string =>
    consent.step === 'choice' ? t('chat.webSearchConsent.title') : t('chat.webSearchConsent.providerTitle');

export const WebSearchConsentDock: React.FC<{ form: FormRequest; consent: WebSearchConsent }> = ({ form, consent }) => {
    const { t } = useI18n();
    const isFromSubagent = useIsRequestFromSubagent(form.sessionID);
    const { pending, answer, dismiss } = useConsentReply(form, consent);
    const title = consentTitle(consent, t);
    const disclosure = React.useContext(ActivityDisclosure);
    useRequestReveal(disclosure ? [form.id] : [], () => disclosure?.reveal());
    return (
        <ComposerFloatingPanel
            role="dialog"
            ariaLabel={title}
            header={disclosure ? (
                <button type="button" className="flex flex-1 min-w-0 items-center gap-2 text-start" aria-expanded={disclosure.expanded} onClick={disclosure.toggle}>
                    <Icon name="global" className="size-3.5 shrink-0 text-primary" />
                    <Icon name={disclosure.expanded ? 'arrow-down-s' : 'arrow-up-s'} className="size-4 shrink-0" />
                    <span className="typography-ui-label min-w-0 truncate">{title}</span>
                    {isFromSubagent && <span className="typography-micro">{t('chat.formCard.fromSubagent')}</span>}
                </button>
            ) : <>
                <Icon name="global" className="size-3.5 shrink-0 text-primary" />
                <span className="typography-ui-label min-w-0 flex-1 truncate text-foreground">{title}</span>
                {isFromSubagent ? (
                    <span className="typography-micro shrink-0 rounded bg-foreground/5 px-1.5 py-0.5 text-muted-foreground">
                        {t('chat.formCard.fromSubagent')}
                    </span>
                ) : null}
            </>}
        >
            <ConsentBody consent={consent} pending={pending} onAnswer={(value) => void answer(value)} onDismiss={() => void dismiss()} />
        </ComposerFloatingPanel>
    );
};

export const WebSearchConsentCard: React.FC<{ form: FormRequest; consent: WebSearchConsent }> = ({ form, consent }) => {
    const { t } = useI18n();
    const { pending, answer, dismiss } = useConsentReply(form, consent);
    return (
        <div className="group w-full pt-0 pb-2">
            <div className="chat-column">
                <div className="-mt-1 rounded-xl border border-edge-muted bg-muted/10">
                    <div className="flex items-center gap-2 border-b border-edge-muted px-3 py-1.5">
                        <Icon name="global" className="size-3.5 text-primary" />
                        <span className="typography-meta font-medium text-foreground">{consentTitle(consent, t)}</span>
                    </div>
                    <ConsentBody consent={consent} pending={pending} onAnswer={(value) => void answer(value)} onDismiss={() => void dismiss()} />
                </div>
            </div>
        </div>
    );
};
