import { ForkSessionDialog } from '@/components/session/ForkSessionDialog';
import { SaveProjectPlanDialog } from '@/components/session/SaveProjectPlanDialog';
import { suggestPlanTitleFromText } from '@/lib/messages/messageText';
import { readableReplyText } from '../../../uiBlocks/replyBlocks';
import { useAssistantForkActions } from '../../../message/body/useAssistantForkActions';
import { useAssistantPlanActions } from '../../../message/body/useAssistantPlanActions';
import type { NativeAssistantEnvironment } from './assistantEnvironment';

export type DialogArgs = { sessionId: string; messageId: string; text: string; environment: NativeAssistantEnvironment['controls']; close: () => void };

export function ForkDialog({ sessionId, messageId, text, environment, close }: DialogArgs) {
    const { effectiveDirectory, sessionProjectRef } = environment;
    const { isForkSubmitting, handleConfirmFork } = useAssistantForkActions({ sessionId, messageId, effectiveDirectory, assistantPlanText: text, onSaved: close });
    return <ForkSessionDialog open onOpenChange={(open) => { if (!open) close(); }} projectDirectory={effectiveDirectory ?? null}
        sourceSessionId={sessionId} worktreeProjectDirectory={sessionProjectRef?.path ?? null} submitting={isForkSubmitting} onConfirm={handleConfirmFork} />;
}

export function PlanDialog({ text, environment, close }: DialogArgs) {
    const { isSavingPlan, handleConfirmSaveAsPlan } = useAssistantPlanActions({ assistantPlanText: text, currentProjectRef: environment.sessionProjectRef, onSaved: close });
    return <SaveProjectPlanDialog open onOpenChange={(open) => { if (!open) close(); }} initialTitle={suggestPlanTitleFromText(readableReplyText(text))}
        sourceText={text} saving={isSavingPlan} onSave={handleConfirmSaveAsPlan} />;
}
