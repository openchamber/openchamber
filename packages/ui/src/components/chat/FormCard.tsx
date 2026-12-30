import { isChatActionUnavailable, useChatActionUnavailable } from '@/components/connection/connectionRecovery';
import React from 'react';
import type { FormField } from '@/lib/opencode/model';
import { Icon } from '@/components/icon/Icon';

import { isIMECompositionEvent } from '@/lib/ime';
import { toast } from '@/components/ui';
import type { FormRequest } from '@/lib/opencode/model';
import type { RecoveredQuestion } from '@/sync/recoverable-questions';
import { noteLocalFormCancelled } from '@/sync/recoverable-questions';
import { readWebSearchConsent } from '@/lib/opencode/websearch';
import { useUIStore } from '@/stores/useUIStore';
import * as sessionActions from '@/sync/session-actions';
import { agentUnavailableFrom, connectionLostMessage, isFormRequestNotFoundError } from '@/sync/form-request-error';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { serializeFormAnswerAsMarkdown } from './formSerializers';
import { dropFormDraft, formDraftScope, formSignatureOf, loadFormDraft, saveFormDraft, subscribeFormDraft } from './formDrafts';
import { FormCopyButtons } from './FormCopyButtons';
import { FormFieldControl } from './FormFieldControl';
import { FormFileSaveError, saveFormAnswer } from './formAnswerFiles';
import { useFormDictating } from './useFormDictating';
import { WebSearchConsentCard } from './WebSearchConsent';
import {
    type FormValues,
    acknowledgeLinks,
    initialFormValues,
    isFieldAnswered,
    missingRequiredKeys,
    valueOf,
    visibleFields,
} from './formCardState';
import { useIsRequestFromSubagent } from './requestSource';

interface FormCardProps {
    form: FormRequest;
    recovered?: RecoveredQuestion;
    inChat?: boolean;
    keepDraft?: boolean;
    directory?: string;
}

export const FormCard: React.FC<FormCardProps> = ({ form, recovered, inChat, keepDraft, directory }) => {
    const webSearchConsent = readWebSearchConsent(form);
    if (webSearchConsent) return <WebSearchConsentCard form={form} consent={webSearchConsent} />;
    return <GenericFormCard form={form} recovered={recovered} inChat={inChat} keepDraft={keepDraft} directory={directory} />;
};

const GenericFormCard: React.FC<FormCardProps> = ({ form, recovered, inChat = false, keepDraft = false, directory }) => {
    const { t } = useI18n();
    const isMobile = useUIStore((state) => state.isMobile);
    const isFromSubagent = useIsRequestFromSubagent(form.sessionID);

    const fields = form.fields;
    const fieldsSignature = formSignatureOf(form);
    const recoveryDirectory = recovered?.directory;
    const draftScope = React.useMemo(
        () => (recoveryDirectory !== undefined || keepDraft || inChat ? formDraftScope(form, recoveryDirectory ?? directory) : null),
        [directory, form, inChat, keepDraft, recoveryDirectory],
    );
    const [restored] = React.useState(() => {
        const draft = draftScope ? loadFormDraft(draftScope) : null;
        return draft?.fieldsSignature === fieldsSignature ? draft : null;
    });
    const [values, setValues] = React.useState<FormValues>(() => (
        restored ? acknowledgeLinks(fields, restored.values) : initialFormValues(fields, { acknowledgeExternal: true })
    ));
    const [responding, setResponding] = React.useState<'submit' | 'cancel' | null>(null);
    const isResponding = responding !== null;
    const respondingRef = React.useRef(false);
    const [hasResponded, setHasResponded] = React.useState(false);
    const [showErrors, setShowErrors] = React.useState(false);

    const mountedIdentityRef = React.useRef<string | null>(null);
    React.useEffect(() => {
        const identity = `${form.id}\u0000${fieldsSignature}`;
        if (mountedIdentityRef.current === identity) return;
        const first = mountedIdentityRef.current === null;
        mountedIdentityRef.current = identity;
        if (!first) {
            const draft = draftScope ? loadFormDraft(draftScope) : null;
            setValues(draft?.fieldsSignature === fieldsSignature ? acknowledgeLinks(fields, draft.values) : initialFormValues(fields, { acknowledgeExternal: true }));
        }
        setHasResponded(false);
        setShowErrors(false);
        // oxlint-disable-next-line react-hooks/exhaustive-deps
    }, [fieldsSignature, form.id]);

    const savedValuesRef = React.useRef<FormValues | null>(restored?.values ?? null);
    React.useLayoutEffect(() => {
        if (!draftScope) return;
        const take = () => {
            const draft = loadFormDraft(draftScope);
            if (!draft || draft.values === savedValuesRef.current || draft.fieldsSignature !== fieldsSignature) return;
            savedValuesRef.current = draft.values;
            setValues(acknowledgeLinks(fields, draft.values));
        };
        take();
        return subscribeFormDraft(draftScope, take);
        // oxlint-disable-next-line react-hooks/exhaustive-deps
    }, [draftScope]);

    React.useEffect(() => {
        if (!draftScope) return;
        const stored = loadFormDraft(draftScope);
        savedValuesRef.current = values;
        saveFormDraft(draftScope, { fieldsSignature, values, step: stored?.fieldsSignature === fieldsSignature ? stored.step : 0 });
    }, [draftScope, fieldsSignature, values]);

    const shown = React.useMemo(() => visibleFields(fields, values), [fields, values]);
    const missing = React.useMemo(() => missingRequiredKeys(fields, values), [fields, values]);
    const canSubmit = missing.length === 0;
    const offline = useChatActionUnavailable();
    const allAnswered = React.useMemo(() => shown.every((field) => isFieldAnswered(field, values)), [shown, values]);

    const draft = draftScope && { scope: draftScope, fieldsSignature, values };
    const dictating = useFormDictating(draft);

    const updateValue = React.useCallback((key: string, patch: Partial<FormValues[string]>) => {
        setValues((previous) => ({ ...previous, [key]: { ...valueOf(previous, key), ...patch } }));
    }, []);

    const finish = React.useCallback(() => {
        if (draftScope) dropFormDraft(draftScope, fieldsSignature);
        if (mountedIdentityRef.current === `${form.id}\u0000${fieldsSignature}`) setHasResponded(true);
    }, [draftScope, fieldsSignature, form.id]);

    const handleSubmit = React.useCallback(async () => {
        if (respondingRef.current || dictating || isChatActionUnavailable()) return;
        if (!canSubmit) {
            setShowErrors(true);
            return;
        }
        if (inChat && !allAnswered) return;
        respondingRef.current = true;
        setResponding('submit');
        try {
            const answer = await saveFormAnswer(fields, values, recoveryDirectory ?? directory);
            if (recovered) {
                await sessionActions.sendRecoveredFormAnswer(recovered, serializeFormAnswerAsMarkdown(form, answer));
            } else {
                await sessionActions.replyToForm(form.sessionID, form.id, answer);
            }
            finish();
        } catch (error) {
            if (error instanceof FormFileSaveError) {
                toast.error(t('chat.chatInput.toast.fileSaveFailed', { files: error.filenames.join(', ') }));
                return;
            }
            if (!recovered && isFormRequestNotFoundError(error)) {
                finish();
                return;
            }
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
            respondingRef.current = false;
            setResponding(null);
        }
    }, [allAnswered, canSubmit, dictating, directory, fields, finish, form, inChat, recovered, recoveryDirectory, t, values]);

    const handleCancel = React.useCallback(async () => {
        if (respondingRef.current || (!recovered && isChatActionUnavailable())) return;
        respondingRef.current = true;
        setResponding('cancel');
        try {
            if (recovered) {
                noteLocalFormCancelled(recovered.sessionID, recovered.form.id);
            } else {
                await sessionActions.cancelForm(form.sessionID, form.id);
            }
            finish();
        } catch (error) {
            if (isFormRequestNotFoundError(error)) {
                finish();
                return;
            }
            const connectionLost = connectionLostMessage(error instanceof Error ? error : null, t);
            if (connectionLost) {
                toast.error(connectionLost);
                return;
            }
            toast.error(t('chat.formCard.cancelFailed'), { description: t('chat.formCard.tryAgain') });
        } finally {
            respondingRef.current = false;
            setResponding(null);
        }
    }, [finish, form.id, form.sessionID, recovered, t]);

    const handleKeyDown = React.useCallback(
        (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
            if (isIMECompositionEvent(event)) return;
            if (event.key === 'Enter' && !event.shiftKey && (!isMobile || event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                void handleSubmit();
            }
        },
        [handleSubmit, isMobile],
    );

    const renderField = (field: FormField) => (
        <FormFieldControl
            key={field.key}
            field={field}
            values={values}
            missing={missing}
            showErrors={showErrors}
            isResponding={isResponding}
            draft={draft}
            updateValue={updateValue}
            onTextKeyDown={handleKeyDown}
        />
    );

    if (hasResponded || fields.length === 0) return null;

    return (
        <div className="group w-full pt-0 pb-2">
            <div className="chat-column">
                <div className="-mt-1 border border-edge-muted rounded-xl bg-muted/10">
                    <div className="px-2 py-1.5 border-b border-edge-muted">
                        <div className="flex items-center gap-2">
                            <Icon name="question" className="h-3.5 w-3.5 text-primary" />
                            <span dir="auto" className="typography-meta font-medium text-foreground">
                                {form.title?.trim() || t('chat.formCard.inputNeeded')}
                            </span>
                            {isFromSubagent ? (
                                <span className="typography-micro text-muted-foreground px-1.5 py-0.5 rounded bg-foreground/5">
                                    {t('chat.formCard.fromSubagent')}
                                </span>
                            ) : null}
                            <div className="ms-auto"><FormCopyButtons form={form} /></div>
                        </div>
                    </div>

                    {recovered ? (
                        <div className="typography-micro bg-[var(--status-warning-background)] px-2 py-1.5 text-[var(--status-warning-text)]">
                            {t(recovered.evidence === 'deferred-on-send' ? 'chat.formCard.deferredNotice' : 'chat.formCard.recoveredNotice')}
                        </div>
                    ) : null}

                    <div className="px-2 py-2 space-y-1">{shown.map(renderField)}</div>

                    <div className="px-2 pb-1.5 pt-1 flex flex-wrap items-center gap-1.5 border-t border-edge-muted">
                        <Button
                            size="sm"
                            onClick={() => void handleSubmit()}
                            disabled={offline || isResponding || dictating || (inChat && !allAnswered)}
                            aria-busy={responding === 'submit'}
                        >
                            <ButtonFeedback state={responding === 'submit' ? 'pending' : null}>{t('chat.formCard.submit')}</ButtonFeedback>
                        </Button>

                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void handleCancel()}
                            disabled={isResponding || (offline && !recovered)}
                            aria-busy={responding === 'cancel'}
                        >
                            <ButtonFeedback state={responding === 'cancel' ? 'pending' : null}>{t('chat.formCard.cancel')}</ButtonFeedback>
                        </Button>

                        {showErrors && !canSubmit ? (
                            <span className="typography-micro text-[var(--status-error)]">
                                {t('chat.formCard.missingRequired')}
                            </span>
                        ) : null}
                        {offline ? <span className="typography-meta text-muted-foreground">{t('connection.unavailable.reconnectToSubmit')}</span> : null}

                    </div>
                </div>
            </div>
        </div>
    );
};
