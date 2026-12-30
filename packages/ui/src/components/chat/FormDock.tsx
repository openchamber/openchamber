import { isChatActionUnavailable, useChatActionUnavailable } from '@/components/connection/connectionRecovery';
import React from 'react';
import { AnimatePresence } from 'motion/react';
import type { FormField } from '@/lib/opencode/model';
import { ComposerFloatingPanel } from './composer/ui/ComposerFloatingPanel';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { cn } from '@/lib/utils';
import { isIMECompositionEvent } from '@/lib/ime';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import type { FormRequest } from '@/lib/opencode/model';
import type { RecoveredQuestion } from '@/sync/recoverable-questions';
import { readWebSearchConsent } from '@/lib/opencode/websearch';
import { useUIStore } from '@/stores/useUIStore';
import { useScopedBlockingForms, useRecoveredQuestions } from '@/sync/sync-context';
import { revealWaitingPage, useRequestReveal } from '@/sync/request-reveal';
import { ActivityItem } from './composer/ui/SessionActivity';
import { ActivityDisclosure, useSessionActivity } from './composer/ui/activityDisclosure';
import { useIsRequestFromSubagent } from './requestSource';
import * as sessionActions from '@/sync/session-actions';
import { agentUnavailableFrom, connectionLostMessage, isFormRequestNotFoundError } from '@/sync/form-request-error';
import { useMobileAutocompleteMaxHeight } from './useMobileAutocompleteMaxHeight';
import { FormDockModeContext, formWaitingBlockId } from './formsInChat';
import { FormCopyButtons } from './FormCopyButtons';
import { FormFieldControl } from './FormFieldControl';
import { FormFileSaveError, saveFormAnswer } from './formAnswerFiles';
import { useFormDictating } from './useFormDictating';
import { WebSearchConsentDock } from './WebSearchConsent';
import { FormMarkdown } from './FormMarkdown';
import { serializeFormAnswerAsMarkdown } from './formSerializers';
import { formDraftScope, formSignatureOf, loadFormDraft, saveFormDraft, dropFormDraft, subscribeFormDraft } from './formDrafts';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { noteLocalFormCancelled } from '@/sync/recoverable-questions';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import {
    type FormValues,
    initialFormValues,
    isFieldAnswered,
    missingRequiredKeys,
    valueOf,
    visibleFields,
} from './formCardState';


interface FormDockProps {
    sessionId: string | null;
    directory?: string;
    hidden: boolean;
}

const dockKey = (form: FormRequest, directory: string | undefined, runtimeKey: string): string =>
    Object.values(formDraftScope(form, directory, runtimeKey)).join('\u0000');

const FormDockView: React.FC<FormDockProps> = ({ sessionId, directory, hidden }) => {
    const mode = React.useContext(FormDockModeContext);
    const inChat = mode === 'in-chat';
    const readingHistory = mode === 'reading';
    const forms = useScopedBlockingForms(sessionId, directory);
    const form = forms[0];
    const webSearchConsent = form ? readWebSearchConsent(form) : null;
    const recovered = useRecoveredQuestions(sessionId, directory);
    const recoveredFirst = form ? undefined : recovered[0];
    const runtimeKey = React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
    const { t } = useI18n();
    const activity = useSessionActivity();
    const firstRequest = form ?? recoveredFirst?.form;
    const present = (content: React.ReactNode) => {
        if (!activity) return <AnimatePresence initial={false}>{content}</AnimatePresence>;
        if (hidden || !firstRequest) return null;
        return (
            <ActivityItem kind="question" icon="question" label={t('chat.activity.question')}
                requestKeys={[...forms, ...recovered.map(item => item.form)].map(request => dockKey(request, directory, runtimeKey))}
                attention={readingHistory || inChat ? undefined : dockKey(firstRequest, directory, runtimeKey)} color="var(--status-warning)">
                {content}
            </ActivityItem>
        );
    };
    if (inChat) {
        const first = form ?? recoveredFirst?.form;
        return present(hidden || !first ? null : (
                    <FormDockPointer
                        key="in-chat"
                        sessionId={sessionId}
                        form={first}
                        waitingForms={[...forms, ...recovered.map((item) => item.form)]}
                    />
        ));
    }
    return present(hidden ? null : form ? (
                webSearchConsent
                    ? <WebSearchConsentDock key={dockKey(form, directory, runtimeKey)} form={form} consent={webSearchConsent} />
                    : <FormDockPanel key={dockKey(form, directory, runtimeKey)} form={form} forms={forms} directory={directory} runtimeKey={runtimeKey} readingHistory={readingHistory} />
            ) : recoveredFirst ? (
                <FormDockPanel
                    key={dockKey(recoveredFirst.form, recoveredFirst.directory ?? directory, runtimeKey)}
                    form={recoveredFirst.form}
                    forms={forms}
                    directory={directory}
                    runtimeKey={runtimeKey}
                    readingHistory={readingHistory}
                    recovered={recoveredFirst}
                />
            ) : null);
};

const FormDockPointer: React.FC<{
    sessionId: string | null;
    form: FormRequest;
    waitingForms: FormRequest[];
}> = ({ sessionId, form, waitingForms }) => {
    const { t } = useI18n();
    const revealCard = React.useCallback((target: FormRequest) => {
        if (sessionId) revealWaitingPage(sessionId, formWaitingBlockId(target));
    }, [sessionId]);
    const revealRequested = React.useCallback((formId: string) => {
        const target = waitingForms.find((item) => item.id === formId);
        if (target) revealCard(target);
    }, [revealCard, waitingForms]);
    useRequestReveal(waitingForms.map((item) => item.id), revealRequested);
    const title = form.title?.trim() || t('chat.formCard.inputNeeded');
    const waiting = waitingForms.length - 1;
    return (
        <ComposerFloatingPanel
            role="region"
            ariaLabel={title}
            compact
            header={<>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <button
                            type="button"
                            onClick={() => revealCard(form)}
                            aria-label={t('chat.formDock.showInChatAria')}
                            className="flex min-w-0 flex-1 items-center gap-2 text-start text-muted-foreground transition-colors hover:text-foreground"
                        >
                            <Icon name="question" className="size-3.5 shrink-0 text-primary" />
                            <Icon name="arrow-up-s" className="size-4 shrink-0" />
                            <span dir="auto" className="typography-ui-label min-w-0 truncate oc-ui-start-align text-foreground">{title}</span>
                        </button>
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={6}>{t('chat.formDock.showInChatAria')}</TooltipContent>
                </Tooltip>
                {waiting > 0 ? (
                    <span className="typography-micro shrink-0 text-muted-foreground">
                        {t('chat.formDock.waiting', { count: String(waiting) })}
                    </span>
                ) : null}
            </>}
        />
    );
};

const FormDockPanel: React.FC<{
    form: FormRequest;
    forms: FormRequest[];
    directory?: string;
    runtimeKey: string;
    readingHistory: boolean;
    recovered?: RecoveredQuestion;
}> = ({ form, forms, directory, runtimeKey, readingHistory, recovered }) => {
    const { t } = useI18n();
    const isMobile = useUIStore((state) => state.isMobile);
    const bodyRef = React.useRef<HTMLDivElement | null>(null);

    const fields = form.fields;
    const fieldsSignature = formSignatureOf(form);
    const draftScope = React.useMemo(
        () => formDraftScope({ id: form.id, sessionID: form.sessionID }, recovered?.directory ?? directory, runtimeKey),
        [directory, form.id, form.sessionID, recovered?.directory, runtimeKey],
    );
    const [restored] = React.useState(() => {
        const draft = loadFormDraft(draftScope);
        return draft?.fieldsSignature === fieldsSignature ? draft : null;
    });
    const [values, setValues] = React.useState<FormValues>(() => restored?.values ?? initialFormValues(fields));
    const [step, setStep] = React.useState(restored?.step ?? 0);
    const [collapse, setCollapse] = React.useState<'open' | 'user' | 'reading'>(readingHistory ? 'reading' : 'open');
    const [answerField, setAnswerField] = React.useState<HTMLElement | null>(null);
    const [seenReadingHistory, setSeenReadingHistory] = React.useState(readingHistory);
    if (seenReadingHistory !== readingHistory) {
        setSeenReadingHistory(readingHistory);
        if (readingHistory && collapse === 'open' && !answerField?.isConnected) setCollapse('reading');
        if (!readingHistory && collapse === 'reading') setCollapse('open');
    }
    const disclosure = React.useContext(ActivityDisclosure);
    const collapsed = disclosure ? !disclosure.expanded : collapse !== 'open';
    const toggleCollapsed = () => {
        if (disclosure) return disclosure.toggle();
        if (collapsed) setCollapse('open');
        else setCollapse(readingHistory ? 'reading' : 'user');
    };
    const trackAnswerFocus = (event: React.FocusEvent<HTMLDivElement>) => {
        setAnswerField(event.type === 'focus' && event.target.matches('textarea, input') ? event.target : null);
    };
    const [responding, setResponding] = React.useState<'submit' | 'cancel' | null>(null);
    const isResponding = responding !== null;
    const respondingRef = React.useRef(false);
    const [showErrors, setShowErrors] = React.useState(false);
    const waiting = forms.length - 1;
    const formIds = React.useMemo(() => forms.map((item) => item.id), [forms]);
    useRequestReveal(formIds, React.useCallback(() => {
        setCollapse('open');
        disclosure?.reveal();
    }, [disclosure]));

    const appliedSignatureRef = React.useRef(fieldsSignature);
    React.useEffect(() => {
        if (appliedSignatureRef.current === fieldsSignature) return;
        appliedSignatureRef.current = fieldsSignature;
        const stored = loadFormDraft(draftScope);
        const draft = stored?.fieldsSignature === fieldsSignature ? stored : null;
        setValues(draft?.values ?? initialFormValues(fields));
        setStep(draft?.step ?? 0);
        setShowErrors(false);
        // oxlint-disable-next-line react-hooks/exhaustive-deps
    }, [fieldsSignature]);

    React.useEffect(() => {
        if (appliedSignatureRef.current !== fieldsSignature) return;
        saveFormDraft(draftScope, { fieldsSignature, values, step });
        return subscribeFormDraft(draftScope, () => {
            const draft = loadFormDraft(draftScope);
            if (draft?.fieldsSignature === fieldsSignature) setValues(draft.values);
        });
    }, [draftScope, fieldsSignature, step, values]);

    const isFromSubagent = useIsRequestFromSubagent(form.sessionID);

    const shown = React.useMemo(() => visibleFields(fields, values), [fields, values]);
    const missing = React.useMemo(() => missingRequiredKeys(fields, values), [fields, values]);
    const canSubmit = missing.length === 0;
    const lastStep = Math.max(0, shown.length - 1);
    const currentStep = Math.min(step, lastStep);
    const currentField = shown[currentStep];
    const answered = React.useMemo(() => shown.map((field) => isFieldAnswered(field, values)), [shown, values]);
    const allAnswered = answered.every(Boolean);
    const offline = useChatActionUnavailable();
    const draft = { scope: draftScope, fieldsSignature, values };
    const dictating = useFormDictating(draft);
    const submitEnabled = !offline && !isResponding && !dictating && allAnswered;

    const availableMaxHeight = useMobileAutocompleteMaxHeight(bodyRef, !collapsed, 320);

    React.useLayoutEffect(() => {
        const focused = document.activeElement;
        if (!focused || !bodyRef.current?.contains(focused)) return;
        focused.scrollIntoView({ block: 'nearest' });
    }, [availableMaxHeight]);

    const updateValue = React.useCallback((key: string, patch: Partial<FormValues[string]>) => {
        setValues((previous) => ({ ...previous, [key]: { ...valueOf(previous, key), ...patch } }));
    }, []);

    const currentFieldKey = currentField?.key;
    const currentFieldIsExternal = currentField?.type === 'external';
    React.useEffect(() => {
        if (!currentFieldKey || !currentFieldIsExternal) return;
        setValues((previous) => {
            const value = valueOf(previous, currentFieldKey);
            if (value.acknowledged) return previous;
            return { ...previous, [currentFieldKey]: { ...value, acknowledged: true } };
        });
    }, [currentFieldIsExternal, currentFieldKey]);

    const handleSubmit = React.useCallback(async (nextValues = values) => {
        if (respondingRef.current || dictating || isChatActionUnavailable()) return;
        if (nextValues === values ? !canSubmit : missingRequiredKeys(fields, nextValues).length > 0) {
            setShowErrors(true);
            const firstMissing = shown.findIndex((field) => missing.includes(field.key));
            if (firstMissing >= 0) setStep(firstMissing);
            return;
        }
        respondingRef.current = true;
        setResponding('submit');
        try {
            const answer = await saveFormAnswer(fields, nextValues, recovered?.directory ?? directory);
            if (recovered) {
                await sessionActions.sendRecoveredFormAnswer(recovered, serializeFormAnswerAsMarkdown(form, answer));
            } else {
                await sessionActions.replyToForm(form.sessionID, form.id, answer);
            }
            dropFormDraft(draftScope, fieldsSignature);
        } catch (error) {
            if (error instanceof FormFileSaveError) {
                toast.error(t('chat.chatInput.toast.fileSaveFailed', { files: error.filenames.join(', ') }));
                return;
            }
            if (!recovered && isFormRequestNotFoundError(error)) {
                dropFormDraft(draftScope, fieldsSignature);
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
    }, [canSubmit, dictating, directory, draftScope, fields, fieldsSignature, form, missing, recovered, shown, t, values]);

    const handleDismiss = React.useCallback(async () => {
        if (respondingRef.current || (!recovered && isChatActionUnavailable())) return;
        respondingRef.current = true;
        setResponding('cancel');
        try {
            if (recovered) {
                noteLocalFormCancelled(recovered.sessionID, recovered.form.id);
            } else {
                await sessionActions.cancelForm(form.sessionID, form.id);
            }
            dropFormDraft(draftScope, fieldsSignature);
        } catch (error) {
            if (!recovered && isFormRequestNotFoundError(error)) {
                dropFormDraft(draftScope, fieldsSignature);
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
    }, [draftScope, fieldsSignature, form.id, form.sessionID, recovered, t]);

    const goNext = React.useCallback(() => {
        setStep(Math.min(currentStep + 1, lastStep));
    }, [currentStep, lastStep]);

    const handleTextKeyDown = React.useCallback(
        (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
            if (isIMECompositionEvent(event)) return;
            if (event.key !== 'Enter' || event.shiftKey) return;
            if (event.ctrlKey || event.metaKey) {
                event.preventDefault();
                void handleSubmit();
                return;
            }
            if (isMobile) return;
            event.preventDefault();
            if (currentStep >= lastStep) void handleSubmit();
            else goNext();
        },
        [currentStep, goNext, handleSubmit, isMobile, lastStep],
    );

    const handlePanelKeyDown = React.useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !isIMECompositionEvent(event)) {
            event.preventDefault();
            void handleSubmit();
        }
    }, [handleSubmit]);

    const title = form.title?.trim() || t('chat.formCard.inputNeeded');
    const stepLabel = (field: FormField, index: number) => field.title?.trim() || t('chat.questionCard.questionFallback', { index: String(index + 1) });
    const singleChoice = disclosure && !recovered && fields.length === 1 && currentField?.type === 'string' && currentField.options?.length;
    const choose = (key: string, patch: Partial<FormValues[string]>) => {
        updateValue(key, patch);
        const own = valueOf(values, key);
        const ownStarted = own.text.trim() !== '' || Boolean(own.files?.length);
        if (singleChoice && !ownStarted && patch.selected?.length === 1 && !patch.custom) {
            void handleSubmit({ ...values, [key]: { ...valueOf(values, key), ...patch } });
        }
    };

    return (
        <ComposerFloatingPanel
            role="dialog"
            ariaLabel={title}
            compact={collapsed}
            holdReserve={collapse === 'reading'}
            header={<>
                <Tooltip>
                <TooltipTrigger asChild>
                <button
                    type="button"
                    onClick={toggleCollapsed}
                    aria-expanded={!collapsed}
                    aria-label={collapsed ? t('chat.formDock.expandAria') : t('chat.formDock.collapseAria')}
                    className="flex min-w-0 flex-1 items-center gap-2 text-start text-muted-foreground transition-colors hover:text-foreground"
                >
                    <Icon name="question" className="size-3.5 shrink-0 text-primary" />
                    <Icon name={collapsed ? 'arrow-up-s' : 'arrow-down-s'} className="size-4 shrink-0" />
                    <span dir="auto" className="typography-ui-label min-w-0 truncate oc-ui-start-align text-foreground">{title}</span>
                    {isFromSubagent ? (
                        <span className="typography-micro shrink-0 rounded bg-foreground/5 px-1.5 py-0.5 text-muted-foreground">
                            {t('chat.formCard.fromSubagent')}
                        </span>
                    ) : null}
                    {(!disclosure || shown.length > 1) && <span className="typography-micro shrink-0 tabular-nums text-muted-foreground">
                        {t('chat.formDock.progress', { current: String(currentStep + 1), total: String(shown.length) })}
                    </span>}
                </button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>{collapsed ? t('chat.formDock.expandAria') : t('chat.formDock.collapseAria')}</TooltipContent>
                </Tooltip>
                {!collapsed && (!disclosure || shown.length > 1) ? (
                    <div className="flex shrink-0 items-center gap-1" role="tablist">
                        {shown.map((field, index) => (
                            <Tooltip key={field.key}>
                                <TooltipTrigger asChild>
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected={index === currentStep}
                                        aria-label={t('chat.formDock.stepAria', { index: String(index + 1), title: stepLabel(field, index) })}
                                        onClick={() => setStep(index)}
                                        className="flex size-4 items-center justify-center"
                                    >
                                        <span
                                            className={cn(
                                                'block size-1.5 rounded-full transition-colors',
                                                index === currentStep
                                                    ? 'bg-foreground'
                                                    : answered[index]
                                                        ? 'bg-foreground/40'
                                                        : 'bg-foreground/15',
                                            )}
                                        />
                                    </button>
                                </TooltipTrigger>
                                <TooltipContent side="top" sideOffset={6}>{stepLabel(field, index)}</TooltipContent>
                            </Tooltip>
                        ))}
                    </div>
                ) : null}
                {waiting > 0 ? (
                    <span className="typography-micro shrink-0 text-muted-foreground">
                        {t('chat.formDock.waiting', { count: String(waiting) })}
                    </span>
                ) : null}
                <FormCopyButtons form={form} />
            </>}
        >
            {!collapsed ? (
                <div onKeyDown={handlePanelKeyDown} onFocus={trackAnswerFocus} onBlur={trackAnswerFocus}>
                    {recovered ? (
                        <div className="typography-micro mx-1.5 mb-1 rounded bg-[var(--status-warning-background)] px-2 py-1.5 text-[var(--status-warning-text)]">
                            {t(recovered.evidence === 'deferred-on-send' ? 'chat.formCard.deferredNotice' : 'chat.formCard.recoveredNotice')}
                        </div>
                    ) : null}
                    <ScrollableOverlay
                        ref={bodyRef}
                        outerClassName="max-h-[50vh]"
                        outerStyle={availableMaxHeight === undefined ? undefined : { maxHeight: Math.max(120, availableMaxHeight - 96) }}
                        className="overscroll-contain px-1.5"
                        disableHorizontal
                    >
                        {currentField ? (
                            currentField.type === 'external' ? (
                                <div className="px-1.5 py-1">
                                    <div className="typography-meta font-medium text-foreground">{stepLabel(currentField, currentStep)}</div>
                                    {currentField.description ? (
                                        <FormMarkdown content={currentField.description} size="micro" className="mb-1 text-muted-foreground" />
                                    ) : null}
                                    <a
                                        href={currentField.url}
                                        target="_blank"
                                        rel="noreferrer noopener"
                                        className="typography-meta inline-flex items-center gap-1 text-primary hover:underline"
                                    >
                                        <Icon name="external-link" className="size-3" />
                                        {t('chat.formCard.openLink')}
                                    </a>
                                    <div className="typography-micro mt-1 text-muted-foreground">{t('chat.formDock.linkInfo')}</div>
                                </div>
                            ) : (
                                <FormFieldControl
                                    key={currentField.key}
                                    field={currentField}
                                    values={values}
                                    missing={missing}
                                    showErrors={showErrors}
                                    isResponding={isResponding}
                                    draft={draft}
                                    updateValue={choose}
                                    onTextKeyDown={handleTextKeyDown}
                                />
                            )
                        ) : null}
                    </ScrollableOverlay>

                    <div className="flex flex-wrap items-center gap-1.5 px-3 pb-2 pt-1">
                        <Button variant="ghost" size="xs" disabled={isResponding || (offline && !recovered)} aria-busy={responding === 'cancel'} onClick={() => void handleDismiss()}>
                            <ButtonFeedback state={responding === 'cancel' ? 'pending' : null}>{t('chat.questionCard.dismiss')}</ButtonFeedback>
                        </Button>
                        {offline ? <span className="typography-meta text-muted-foreground">{t('connection.unavailable.reconnectToSubmit')}</span> : null}
                        {showErrors && !canSubmit ? (
                            <span className="typography-micro min-w-0 truncate text-[var(--status-error)]">{t('chat.formCard.missingRequired')}</span>
                        ) : null}
                        <div className="min-w-0 flex-1" />
                        {currentStep > 0 ? (
                            <Button variant="outline" size="xs" disabled={isResponding} onClick={() => setStep(currentStep - 1)}>
                                {t('chat.formDock.back')}
                            </Button>
                        ) : null}
                        {currentStep < lastStep ? (
                            <Button variant="outline" size="xs" disabled={isResponding} onClick={goNext}>
                                {t('chat.questionCard.next')}
                            </Button>
                        ) : (
                            <Button size="xs" disabled={!submitEnabled} aria-busy={responding === 'submit'} onClick={() => void handleSubmit()}>
                                <ButtonFeedback state={responding === 'submit' ? 'pending' : null}>
                                    <Icon name="check" className="size-3.5" />
                                    {t('chat.formCard.submit')}
                                </ButtonFeedback>
                            </Button>
                        )}
                    </div>
                </div>
            ) : null}
        </ComposerFloatingPanel>
    );
};

export const FormDock = React.memo(FormDockView);
