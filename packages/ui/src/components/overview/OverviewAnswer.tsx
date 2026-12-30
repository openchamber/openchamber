import React from 'react';
import { FormFieldControl } from '@/components/chat/FormFieldControl';
import {
  buildFormAnswer,
  initialFormValues,
  isFieldAnswered,
  valueOf,
  type FormValues,
} from '@/components/chat/formCardState';
import { dropFormDraft, formDraftScope, formSignatureOf, loadFormDraft, saveFormDraft, subscribeFormDraft } from '@/components/chat/formDrafts';
import { isChatActionUnavailable, useChatActionUnavailable } from '@/components/connection/connectionRecovery';
import { toast } from '@/components/ui';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { useI18n } from '@/lib/i18n';
import { isIMECompositionEvent } from '@/lib/ime';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { isNodeUnreachable, useNodeMark } from '@/lib/locations/nodes-store';
import { formToolOf } from '@/lib/opencode/session-status';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { agentUnavailableFrom, connectionLostMessage, isRequestSettledError } from '@/sync/form-request-error';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useGlobalBlockingRequestsStore } from '@/sync/global-blocking-requests';
import { replyToForm } from '@/sync/session-actions';
import { sessionReadDirectory } from '@/sync/session-read-directory';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { OverviewQuestionText } from './OverviewQuestionText';
import type { OverviewAnswerArea } from './useOverviewData';

const areaIdOf = (rowId: string) => `overview-area-${rowId}`;
const buttonIdOf = (rowId: string) => `overview-answer-${rowId}`;

export const OverviewAnswerButton: React.FC<{ rowId: string; expanded: boolean; onClick: () => void }> = ({ rowId, expanded, onClick }) => {
  const { t } = useI18n();
  return (
    <Button size="xs" variant="ghost" id={buttonIdOf(rowId)} aria-expanded={expanded} aria-controls={expanded ? areaIdOf(rowId) : undefined} onClick={onClick}>
      {t('overview.action.answer')}
    </Button>
  );
};

export const OverviewAnswer: React.FC<{
  layout: 'page' | 'mobile';
  area: OverviewAnswerArea;
  onClose: () => void;
  onOpen: () => void;
}> = ({ layout, area: { session: { id: rootSessionId }, form, fields, gone }, onClose, onOpen }) => {
  const { t } = useI18n();
  const id = areaIdOf(rootSessionId);
  const signature = formSignatureOf(form);
  const [scope] = React.useState(() => formDraftScope(form, useSessionUIStore.getState().getDirectoryForSession(rootSessionId) ?? undefined));
  const subscribe = React.useCallback((notify: () => void) => subscribeFormDraft(scope, notify), [scope]);
  const draft = React.useSyncExternalStore(subscribe, () => loadFormDraft(scope));
  const [untouched] = React.useState(() => initialFormValues(fields));
  const stored = draft?.fieldsSignature === signature ? draft.values : untouched;
  const [kept, setKept] = React.useState(stored);
  if (!gone && kept !== stored) setKept(stored);
  const values = gone ? kept : stored;
  const [sending, setSending] = React.useState(false);
  const sendingRef = React.useRef(false);
  const offline = useChatActionUnavailable();
  const directory = useGlobalBlockingRequestsStore((state) => state.bySession.get(form.sessionID)?.directory);
  const machine = useNodeMark(nodeIdOfLocation(directory));
  const machineOffline = isNodeUnreachable(machine);
  const answered = gone && !sending;
  const canSubmit = !gone && !offline && !machineOffline && !sending && fields.every((field) => isFieldAnswered(field, values));
  const tool = formToolOf(form.metadata);
  const runtimeKey = React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
  const [askedIn, setAskedIn] = React.useState(directory);
  if (!gone && directory && askedIn !== directory) setAskedIn(directory);
  const readDirectory = askedIn ? sessionReadDirectory(form.sessionID, askedIn) ?? askedIn : undefined;
  const askedFrom = useSessionUIStore((state) => state.getDirectoryForSession(form.sessionID));
  const revertedFrom = useGlobalSessionsStore((state) => state.entityById.get(form.sessionID)?.revert?.messageID);

  const focusArea = React.useCallback((area: HTMLDivElement | null) => {
    if (!area) return;
    area.focus();
    return () => {
      if (area.contains(document.activeElement)) document.getElementById(buttonIdOf(rootSessionId))?.focus();
    };
  }, [rootSessionId]);

  const updateValue = (key: string, patch: Partial<FormValues[string]>) => {
    const saved = loadFormDraft(scope);
    const latest = saved?.fieldsSignature === signature ? saved : null;
    const base = latest?.values ?? untouched;
    saveFormDraft(scope, { fieldsSignature: signature, values: { ...base, [key]: { ...valueOf(base, key), ...patch } }, step: latest?.step ?? 0 });
  };

  const submit = async () => {
    if (sendingRef.current || !canSubmit || isChatActionUnavailable()) return;
    sendingRef.current = true;
    setSending(true);
    try {
      await replyToForm(form.sessionID, form.id, buildFormAnswer(fields, values));
      onClose();
      dropFormDraft(scope, signature);
    } catch (error) {
      const failure = error instanceof Error ? error : null;
      const area = document.getElementById(id);
      area?.focus();
      if (failure && isRequestSettledError(failure)) {
        if (!area) toast.info(t('overview.toast.answerGone'));
        return;
      }
      const agent = agentUnavailableFrom(failure);
      const lost = connectionLostMessage(failure, t);
      if (agent) toast.error(t('chat.chatInput.toast.agentUnavailable', { agent }));
      else if (lost) toast.error(lost);
      else toast.error(t('chat.formCard.submitFailed'), { description: t('chat.formCard.tryAgain') });
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const onTextKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isIMECompositionEvent(event) || event.key !== 'Enter' || event.shiftKey) return;
    if (layout === 'mobile' && !event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    void submit();
  };

  const questions = fields.map((field) => (
    <FormFieldControl
      key={field.key}
      field={field}
      values={values}
      missing={[]}
      showErrors={false}
      isResponding={sending || gone}
      updateValue={updateValue}
      onTextKeyDown={onTextKeyDown}
    />
  ));

  return (
    <div
      ref={focusArea}
      id={id}
      role="region"
      aria-label={form.title || t('chat.formCard.inputNeeded')}
      tabIndex={-1}
      className="flex min-w-0 flex-col gap-1 pe-2 ps-8 pb-2 [overflow-wrap:anywhere] focus-visible:outline-none"
    >
      {form.sessionID !== rootSessionId ? <span className="typography-micro text-muted-foreground">{t('chat.formCard.fromSubagent')}</span> : null}
      {tool ? (
        <OverviewQuestionText
          key={JSON.stringify([runtimeKey, form.sessionID, form.id, tool, readDirectory, revertedFrom])}
          layout={layout}
          sessionID={form.sessionID}
          tool={tool}
          directory={readDirectory}
          linkDirectory={askedFrom}
          revertedFrom={revertedFrom}
          connectionLost={offline}
        />
      ) : null}
      {layout === 'mobile' ? <div>{questions}</div> : <ScrollableOverlay outerClassName="max-h-[50vh]" className="overscroll-contain" disableHorizontal>{questions}</ScrollableOverlay>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="xs" disabled={!canSubmit} aria-busy={sending || undefined} onClick={() => void submit()}>
          <ButtonFeedback state={sending ? 'pending' : null}>{t('chat.formCard.submit')}</ButtonFeedback>
        </Button>
        {answered ? (
          <>
            <Button size="xs" variant="ghost" onClick={onClose}>{t('dialog.common.actions.close')}</Button>
            <span role="status" className="min-w-0 flex-1 typography-micro text-muted-foreground">{t('overview.toast.answerGone')}</span>
          </>
        ) : <Button size="xs" variant="ghost" onClick={onOpen}>{t('overview.action.open')}</Button>}
        {offline && !gone ? <span className="typography-micro text-muted-foreground">{t('connection.unavailable.reconnectToSubmit')}</span> : null}
        {!offline && !gone && machineOffline ? (
          <span className="typography-micro text-muted-foreground">{t('chat.chatInput.machines.unavailableShort', { machine: machine?.name ?? '' })}</span>
        ) : null}
      </div>
    </div>
  );
};
