import * as React from 'react';

import { useMobileAppActions } from '@/apps/mobileAppContext';
import { useFireworksCelebration } from '@/contexts/FireworksContext';
import { Icon } from '@/components/icon/Icon';
import { DiffViewIcon } from '@/components/icons/DiffIcon';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { forgetLabelWrite } from '@/components/references/labelWrites';
import { REFERENCE_META_TEXT, referenceNumberLabel } from '@/components/references/referencePickerItems';
import type { IconName } from '@/components/icon/icons';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { rememberReviewWriteAccess, reviewDraftCount, useChangeRequestReview } from '@/components/review/useChangeRequestReview';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { usePendingComposerReferences, type ComposerReferenceHandoff } from '@/components/chat/composer/pendingComposerReferences';
import type { ReferencePickerItem, ReferencePickerSelection } from '@/components/references/referencePickerItems';
import { readTrackerItemDetail } from '@/components/references/referenceSources';
import { readTrackerDescriptor } from '@/lib/trackers/registry';
import { resolveComposerReferences } from '@/components/references/resolveComposerReferences';
import { readMergeMethod, rememberMergeMethod, type RememberedMergeMethod } from '@/components/views/git/mergeMethodPreference';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import type { RepositoryChangeRequestReference, RepositoryDiscussionReference, PullRequestStack, SourceControlReadContext } from '@/lib/api/types';
import type { PullRequestSource } from '@/lib/diff/pullRequestDiff';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { IssueCloseReason } from '@/lib/source-control/mutation-writes';
import type { ChangeRequestSubmitRequirement, DiscussionCloseReason, DraftChangeRequestInput, MergeBypass, MergeChangeRequestInput, SetStateInput, SourceControlCapabilities } from '@/lib/source-control/types';
import { useChangeRequestDiffServing, useSourceControlProvider } from '@/lib/source-control/providers/registry';
import { formatChangeRequestReference } from '@/lib/source-control/providers/terminology';
import { branchActionPayload, branchActionsFor } from './branchAction';
import { claimChangeRequestWrite, releaseChangeRequestWrite, useChangeRequestWrite } from './changeRequestWrites';
import { usePullRequestSelectionStore } from '@/stores/usePullRequestSelectionStore';
import { useUIStore } from '@/stores/useUIStore';
import { useWalkthroughStore } from '@/stores/useWalkthroughStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { getRuntimeKey } from '@/lib/runtime-switch';
import type { TrackedThread } from '@/lib/trackedItems/model';
import { useTrackedRecords } from '@/stores/useTrackedItemsStore';
import { useSession } from '@/sync/sync-context';
import { resolvePullLinkTarget } from './boardRepository';
import { mergeBypassMessage, offeredMergeBypass } from './mergeBypass';
import { landsWithIt, mergeChoiceOf } from './mergeChoice';
import { newMutationKey } from './mutationKey';
import { mutationTarget } from './updateItemComment';

export type SourceBoardProject = { id: string; path: string };

const MERGE_METHOD_LABELS = {
    squash: 'gitView.pr.mergeMethod.squash',
    merge: 'gitView.pr.mergeMethod.merge',
    rebase: 'gitView.pr.mergeMethod.rebase',
    submit: 'gitView.pr.mergeMethod.submit',
} as const;

const MERGE_METHOD_KEYS = {
    merge: 'sourceBoard.merge.method.merge',
    squash: 'sourceBoard.merge.method.squash',
    rebase: 'sourceBoard.merge.method.rebase',
    submit: 'sourceBoard.merge.method.submit',
} as const;


const isStackable = (pull: RepositoryChangeRequestReference): boolean => (
    !pull.headRepo
    || (pull.headRepo.owner.toLowerCase() === pull.sourceRepo.owner.toLowerCase() && pull.headRepo.repo.toLowerCase() === pull.sourceRepo.repo.toLowerCase())
);

const selectionOf = (item: ReferencePickerItem): ReferencePickerSelection => (
    item.source === 'tracker' ? item : { source: 'repository', reference: item.reference, includeDiff: false }
);

function useCapabilities(context: SourceControlReadContext | null): SourceControlCapabilities | null {
    const { sourceControl } = useRuntimeAPIs();
    const [state, setState] = React.useState<{ context: SourceControlReadContext; capabilities: SourceControlCapabilities } | null>(null);
    React.useEffect(() => {
        if (!context) return;
        let cancelled = false;
        void sourceControl.capabilities(context, context.directory, { noDeviceGrant: true })
            .then((capabilities) => { if (!cancelled) setState({ context, capabilities }); })
            .catch(() => undefined);
        return () => { cancelled = true; };
    }, [context, sourceControl]);
    return state && state.context === context ? state.capabilities : null;
}

const ActionButton: React.FC<{
    icon: IconName;
    label: string;
    shortLabel?: string;
    tooltip: string;
    onClick: () => void;
    busy?: boolean;
    disabled?: boolean;
}> = ({ icon, label, shortLabel, tooltip, onClick, busy = false, disabled = false }) => (
    <ButtonTooltip label={tooltip}>
        <Button size="xs" variant="outline" aria-label={label} onClick={onClick} disabled={busy || disabled}>
            <Icon name={busy ? 'loader-4' : icon} className={busy ? 'size-3.5 animate-spin' : 'size-3.5'} />
            {shortLabel ? <span className="hidden @[480px]:inline">{shortLabel}</span> : label}
        </Button>
    </ButtonTooltip>
);

export const SourceBoardActions: React.FC<{
    item: ReferencePickerItem;
    project: SourceBoardProject | null;
    context: SourceControlReadContext | null;
    onStartWorktree: (project: SourceBoardProject, selection: ReferencePickerSelection) => void;
    onChanged: () => void | Promise<void>;
    startIn?: React.ReactNode;
    onLeave?: () => void;
    worktreeAvailable: boolean;
    stack?: PullRequestStack | null;
    onStartOnTop?: (pull: RepositoryChangeRequestReference) => void;
    submitRequirements?: ChangeRequestSubmitRequirement[];
    submitRequirementsUnreadable?: boolean;
    mergeable?: boolean | null;
    branchWriteAccess?: boolean;
    mergeBypass?: MergeBypass;
}> = ({ item, project, context: readContext, onStartWorktree, onChanged, startIn, onLeave, worktreeAvailable, stack = null, onStartOnTop, submitRequirements, submitRequirementsUnreadable = false, mergeable = null, branchWriteAccess, mergeBypass }) => {
    const context = readContext?.linked ? null : readContext;
    const { t } = useI18n();
    const { sourceControl, trackers } = useRuntimeAPIs();
    const confirmation = useConfirmDialog();
    const { triggerFireworks } = useFireworksCelebration();

    const pull: RepositoryChangeRequestReference | null = item.source === 'repository' && item.reference.kind === 'pull' ? item.reference : null;
    const descriptor = useSourceControlProvider(pull?.provider);
    const openPull = pull && pull.state === 'open' ? pull : null;
    const busy = useChangeRequestWrite(openPull);
    const readBack = () => Promise.resolve(onChanged()).catch(() => undefined);
    const trackedPulls = React.useMemo<TrackedThread<'pull'>[]>(() => openPull && context ? [{
        provider: context.provider, instance: context.instance, accountId: context.accountId,
        kind: 'pull', owner: openPull.sourceRepo.owner, repo: openPull.sourceRepo.repo, number: openPull.number,
    }] : [], [context, openPull]);
    const [liveRecord] = useTrackedRecords(trackedPulls);
    const liveMerge = liveRecord?.type === 'pull' ? liveRecord.state : null;
    const waitingMerge = liveMerge?.state === 'open' && (liveMerge.isInMergeQueue || liveMerge.autoMergeRequest);
    const waitingLabel = liveMerge?.isInMergeQueue
        ? liveMerge.mergeQueueEntry?.position != null
            ? t('sourceBoard.merge.queuePosition', { position: liveMerge.mergeQueueEntry.position })
            : t('sourceBoard.merge.inQueue')
        : t('sourceBoard.merge.autoMerge');
    const capabilities = useCapabilities(openPull ? context : null);

    const currentSessionId = useSessionUIStore((state) => (state.newSessionDraft?.open ? null : state.currentSessionId));
    const currentSession = useSession(currentSessionId, currentSessionId ? useSessionUIStore.getState().getDirectoryForSession(currentSessionId) ?? undefined : undefined);

    const attachToComposer = (target: ComposerReferenceHandoff) => {
        void resolveComposerReferences([selectionOf(item)], {
            sourceControl,
            context: readContext,
            readTrackerDetail: (provider, itemId, instance) => (trackers
                ? readTrackerItemDetail(trackers, provider, itemId, instance)
                : Promise.reject(new Error('Trackers are not available here'))),
            trackerName: (provider) => readTrackerDescriptor(provider).name,
        }).then(({ references, failures }) => {
            if (references.length > 0) usePendingComposerReferences.getState().push(references, target);
            const failure = failures[0];
            if (failure) toast.error(t('sourceBoard.error.attachFailed', { item: failure.label }), { description: failure.error });
        });
    };

    const startSession = () => {
        if (!project) return;
        useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: project.id, directoryOverride: project.path });
        onLeave?.();
        const { workDraftId } = useSessionUIStore.getState().newSessionDraft;
        if (workDraftId) attachToComposer({ kind: 'draft', workDraftId, runtimeKey: getRuntimeKey() });
    };

    const attachToCurrentSession = () => {
        if (!currentSessionId) return;
        useUIStore.getState().closeMainSurfaces();
        onLeave?.();
        attachToComposer({ kind: 'session', sessionId: currentSessionId });
    };

    const [chosenMethod, setChosenMethod] = React.useState<RememberedMergeMethod>(readMergeMethod);
    const { methods: mergeMethods, method: mergeMethod, unmet, hold: submitHold, blocked: submitBlocked } = mergeChoiceOf({
        allowed: capabilities?.mergeChangeRequests ? capabilities.mergeMethods ?? [] : [],
        remembered: chosenMethod,
        checksRequirements: descriptor.features.submitRequirements,
        requirements: submitRequirements,
        requirementsUnreadable: submitRequirementsUnreadable,
        mergeable,
    });
    const chooseMergeMethod = (value: string) => {
        const method = mergeMethods.find((candidate) => candidate === value);
        if (!method || method === 'submit') return;
        setChosenMethod(method);
        rememberMergeMethod(method);
    };
    const submits = mergeMethod === 'submit';
    const reference = pull ? formatChangeRequestReference(descriptor, pull.number) : '';
    const referenceOf = (number: number) => formatChangeRequestReference(descriptor, number);
    const landsBelow = openPull ? landsWithIt({ stack, number: openPull.number, method: mergeMethod }) : [];
    const submitsBelow = submits && landsBelow.length > 0
        ? t(landsBelow.length === 1 ? 'sourceBoard.submit.alsoBelow.one' : 'sourceBoard.submit.alsoBelow.other', { count: landsBelow.length })
        : null;

    const stackOnTop = onStartOnTop && openPull && descriptor.features.branchHeads && isStackable(openPull) ? () => onStartOnTop(openPull) : null;
    const stackOnTopLabel = t('stacks.actions.newOnTop');

    const bypassOffer = context && mergeMethod && !submits ? offeredMergeBypass(openPull, mergeBypass, liveMerge) : null;

    const merge = async (origin?: HTMLElement, bypass?: MergeBypass) => {
        if (!openPull || !context || !mergeMethod || submitBlocked) return;
        if (!claimChangeRequestWrite(openPull, 'confirm')) return;
        try {
            const methodNote = t(MERGE_METHOD_KEYS[mergeMethod], { base: openPull.base });
            const stackNote = submits
                ? submitsBelow
                : landsBelow.length === 0
                    ? null
                    : landsBelow.length === 1
                        ? t('stacks.merge.alsoBelow.one', { reference: referenceOf(landsBelow[0].number) })
                        : t('stacks.merge.alsoBelow.other', { count: landsBelow.length, references: landsBelow.map((layer) => referenceOf(layer.number)).join(', ') });
            const landing = stackNote ? `${stackNote}\n\n${methodNote}` : methodNote;
            const approved = await confirmation.confirm(bypass ? {
                title: t('sourceBoard.merge.bypass.confirmTitle', { reference }),
                message: `${mergeBypassMessage(t, { title: openPull.title, base: openPull.base, holds: bypass.holds })}\n\n${landing}`,
                action: t('sourceBoard.merge.bypass.confirm'),
                destructive: true,
            } : {
                title: submitsBelow
                    ? t(landsBelow.length === 1 ? 'sourceBoard.submit.confirmTitleWithChain.one' : 'sourceBoard.submit.confirmTitleWithChain.other', { reference, count: landsBelow.length })
                    : t(`sourceBoard.merge.confirmTitle.${descriptor.terminology.changeRequest}`, { reference }),
                message: landing,
                action: t(submits ? 'gitView.pr.mergeMethod.submit' : 'sourceBoard.actions.merge'),
            });
            if (!approved) return;
            claimChangeRequestWrite(openPull, 'merge', 'confirm');
            try {
                const payload: MergeChangeRequestInput = {
                    ...context,
                    idempotencyKey: newMutationKey(),
                    target: mutationTarget(openPull),
                    method: mergeMethod,
                };
                if (bypass) payload.bypassRules = true;
                const receipt = await sourceControl.changeRequestMerge(payload);
                const { merged, outcome, message } = receipt.result;
                if (merged) forgetLabelWrite(openPull);
                if (merged) triggerFireworks({ kind: 'merge', volleys: 2 + landsBelow.length, origin });
                if (submits) {
                    if (merged) toast.success(t('sourceBoard.toast.submitted', { reference }));
                    else toast.message(t('sourceBoard.toast.notSubmitted', { reference }), { description: message });
                } else if (merged) {
                    toast.success(landsBelow.length === 0
                        ? t('sourceBoard.toast.merged', { reference })
                        : landsBelow.length === 1
                            ? t('stacks.toast.mergedWithBelow.one', { reference })
                            : t('stacks.toast.mergedWithBelow.other', { reference, count: landsBelow.length }));
                } else if (outcome === 'queued') {
                    toast.message(t('sourceBoard.toast.mergeQueued', { reference }));
                } else if (outcome === 'auto-merge') {
                    toast.message(t('sourceBoard.toast.autoMerge', { reference }));
                } else if (outcome === 'merging') {
                    toast.message(t('sourceBoard.toast.mergeRunning', { reference }), { description: t('sourceBoard.toast.mergeRunningDescription') });
                } else {
                    toast.message(t('sourceBoard.toast.notMerged', { reference }), { description: message });
                }
            } catch (error) {
                toast.error(t(submits ? 'sourceBoard.toast.submitFailed' : 'sourceBoard.toast.mergeFailed', { reference }), { description: error instanceof Error ? error.message : String(error) });
            }
            await readBack();
        } finally {
            releaseChangeRequestWrite(openPull);
        }
    };

    const changeBranch = async (action: 'update' | 'rebase') => {
        if (!openPull || !context) return;
        const label = referenceNumberLabel(openPull, descriptor);
        if (!claimChangeRequestWrite(openPull, action === 'rebase' ? 'confirm' : 'branch')) return;
        try {
            if (action === 'rebase') {
                const approved = await confirmation.confirm({
                    title: t('sourceBoard.rebase.confirmTitle', { reference: label, base: openPull.base }),
                    message: t('sourceBoard.rebase.confirmMessage'),
                    action: t('sourceBoard.actions.rebase'),
                });
                if (!approved) return;
                claimChangeRequestWrite(openPull, 'branch', 'confirm');
            }
            try {
                const payload = { ...context, idempotencyKey: newMutationKey(), ...branchActionPayload(openPull) };
                if (action === 'update') await sourceControl.changeRequestUpdateBranch(payload);
                else await sourceControl.changeRequestRebase(payload);
                toast.success(t(action === 'update' ? 'sourceBoard.actions.branchUpdated' : 'sourceBoard.actions.rebased', { reference: label }));
            } catch (error) {
                toast.error(
                    t(action === 'update' ? 'sourceBoard.actions.branchUpdateFailed' : 'sourceBoard.actions.rebaseFailed', { reference: label }),
                    { description: error instanceof Error ? error.message : String(error) },
                );
            }
            await readBack();
        } finally {
            releaseChangeRequestWrite(openPull);
        }
    };

    const cancelMerge = async () => {
        if (!openPull || !context) return;
        if (!claimChangeRequestWrite(openPull, 'merge')) return;
        try {
            const receipt = await sourceControl.changeRequestMerge({
                ...context, idempotencyKey: newMutationKey(), method: chosenMethod, cancel: true,
                target: mutationTarget(openPull),
            });
            toast.success(t(receipt.result.merged ? 'sourceBoard.toast.merged' : 'sourceBoard.toast.mergeCancelled', { reference }));
        } catch (error) {
            toast.error(t('sourceBoard.toast.mergeCancelFailed', { reference }), { description: error instanceof Error ? error.message : String(error) });
        }
        try { await readBack(); } finally { releaseChangeRequestWrite(openPull); }
    };

    const branchActions = context ? branchActionsFor(openPull, descriptor.features, { waitingMerge: Boolean(waitingMerge), branchWriteAccess }) : [];

    const hasMergeMenu = mergeMethods.length > 1 || bypassOffer !== null;
    const bypassItem = bypassOffer ? (
        <DropdownMenuItem onSelect={() => void merge(undefined, bypassOffer)}>
            {t('sourceBoard.merge.bypass.action')}
        </DropdownMenuItem>
    ) : null;

    const maintenance = (
        <>
            {waitingMerge ? (
                <>
                    <span className="text-muted-foreground typography-small">{waitingLabel}</span>
                    <ActionButton icon="close" label={t('sourceBoard.merge.cancel')} tooltip={t('contextTooltips.tracker.cancelMerge')} onClick={() => void cancelMerge()} busy={busy === 'merge'} disabled={busy !== null} />
                    {bypassItem ? (
                        <DropdownMenu>
                            <ButtonTooltip label={t('sourceBoard.merge.bypass.moreAria')}>
                                <DropdownMenuTrigger asChild>
                                    <Button size="xs" variant="ghost" disabled={busy !== null} aria-label={t('sourceBoard.merge.bypass.moreAria')}>
                                        <Icon name="more" className="size-3.5" />
                                    </Button>
                                </DropdownMenuTrigger>
                            </ButtonTooltip>
                            <DropdownMenuContent align="start" className="w-64">{bypassItem}</DropdownMenuContent>
                        </DropdownMenu>
                    ) : null}
                </>
            ) : openPull && !openPull.draft && mergeMethod ? (
                <div className="flex max-w-full items-center">
                    <ButtonTooltip label={t(submits ? 'contextTooltips.tracker.submitTo' : 'contextTooltips.tracker.mergeInto', { branch: openPull.base })}>
                        <Button
                            size="xs"
                            variant="outline"
                            className={cn('min-w-0', hasMergeMenu && 'rounded-e-none')}
                            aria-label={t(MERGE_METHOD_LABELS[mergeMethod])}
                            disabled={busy !== null || submitBlocked}
                            onClick={(event) => void merge(event.currentTarget)}
                        >
                            <Icon name={busy === 'merge' ? 'loader-4' : 'git-merge'} className={busy === 'merge' ? 'size-3.5 animate-spin' : 'size-3.5'} />
                            <span className="truncate">{t(mergeMethod === 'merge' ? 'gitView.operation.merge' : MERGE_METHOD_LABELS[mergeMethod])}</span>
                        </Button>
                    </ButtonTooltip>
                    {hasMergeMenu ? (
                        <DropdownMenu>
                            <ButtonTooltip label={t('contextTooltips.tracker.chooseMergeMethod')}>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        size="xs"
                                        variant="outline"
                                        className="ms-px shrink-0 rounded-s-none"
                                        disabled={busy !== null}
                                        aria-label={t('sourceBoard.merge.methodAria')}
                                    >
                                        <Icon name="arrow-down-s" className="size-3.5" />
                                    </Button>
                                </DropdownMenuTrigger>
                            </ButtonTooltip>
                            <DropdownMenuContent align="start" className="w-64">
                                <DropdownMenuRadioGroup value={mergeMethod} onValueChange={(value) => chooseMergeMethod(String(value))}>
                                    {mergeMethods.map((method) => (
                                        <DropdownMenuRadioItem key={method} value={method}>{t(MERGE_METHOD_LABELS[method])}</DropdownMenuRadioItem>
                                    ))}
                                </DropdownMenuRadioGroup>
                                {bypassItem ? <DropdownMenuSeparator /> : null}
                                {bypassItem}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    ) : null}
                </div>
            ) : null}
            {branchActions.map((branchAction) => {
                const branchLabel = t(branchAction === 'update' ? 'sourceBoard.actions.updateBranch' : 'sourceBoard.actions.rebase');
                return (
                    <ActionButton
                        key={branchAction}
                        icon={branchAction === 'update' ? 'arrow-up-double' : 'git-branch'}
                        label={branchLabel}
                        shortLabel={t(branchAction === 'update' ? 'sessions.sidebar.footer.actions.update' : 'gitView.operation.rebase')}
                        tooltip={branchLabel}
                        onClick={() => void changeBranch(branchAction)}
                        busy={busy === 'branch'}
                        disabled={busy !== null}
                    />
                );
            })}
            {openPull && !openPull.draft && unmet.length > 0 ? (
                <span
                    className="min-w-0 max-w-[16rem] truncate typography-meta text-muted-foreground"
                    title={unmet.map((requirement) => requirement.description ? `${requirement.name}: ${requirement.description}` : requirement.name).join('\n')}
                >
                    {t('sourceBoard.submit.needs', { requirements: unmet.map((requirement) => requirement.name).join(', ') })}
                </span>
            ) : openPull && !openPull.draft && submitHold ? (
                <span className="min-w-0 max-w-[16rem] truncate typography-meta text-muted-foreground">
                    {t(submitHold === 'unreadable' ? 'sourceBoard.submit.unreadable' : 'sourceBoard.submit.notSubmittable')}
                </span>
            ) : openPull && !openPull.draft && submitsBelow ? (
                <span className="min-w-0 max-w-[16rem] truncate typography-meta text-muted-foreground" title={submitsBelow}>
                    {submitsBelow}
                </span>
            ) : null}
            {stackOnTop && !project ? <ActionButton icon="stack" label={stackOnTopLabel} tooltip={t('contextTooltips.tracker.startOnTop')} onClick={stackOnTop} /> : null}
        </>
    );

    return (
        <div className="@container flex flex-wrap items-center gap-1">
            {startIn}
            {maintenance}
            {project || currentSessionId ? (
                <DropdownMenu>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <DropdownMenuTrigger asChild>
                                <Button size="xs" variant="default" className="ms-auto" aria-label={t('sourceBoard.actions.attach')}>
                                    <Icon name="attachment-2" className="size-3.5" />
                                    <span className="hidden @[340px]:inline">{t('chat.textSelection.comment.attach')}</span>
                                    <Icon name="arrow-down-s" className="size-3.5 opacity-70" />
                                </Button>
                            </DropdownMenuTrigger>
                        </TooltipTrigger>
                        <TooltipContent sideOffset={6}>{t('contextTooltips.tracker.chooseAttachTarget')}</TooltipContent>
                    </Tooltip>
                    <DropdownMenuContent align="end" className="w-64">
                        {currentSessionId ? (
                            <DropdownMenuItem onSelect={attachToCurrentSession}>
                                <Icon name="chat-4" className="size-4 shrink-0" />
                                <span className="flex min-w-0 flex-col">
                                    <span>{t('sourceBoard.actions.currentSession')}</span>
                                    {currentSession?.title ? (
                                        <span className="truncate typography-micro text-muted-foreground">{currentSession.title}</span>
                                    ) : null}
                                </span>
                            </DropdownMenuItem>
                        ) : null}
                        {project ? (
                            <>
                                <DropdownMenuItem onSelect={startSession}>
                                    <Icon name="chat-new" className="size-4 shrink-0" />
                                    {t('sourceBoard.actions.newSession')}
                                </DropdownMenuItem>
                                {worktreeAvailable ? (
                                    <DropdownMenuItem onSelect={() => onStartWorktree(project, selectionOf(item))}>
                                        <Icon name="worktree" className="size-4 shrink-0" />
                                        {t(pull ? 'sourceBoard.actions.checkoutWorktree' : 'sourceBoard.actions.newWorktreeSession')}
                                    </DropdownMenuItem>
                                ) : null}
                                {worktreeAvailable && stackOnTop ? (
                                    <DropdownMenuItem onSelect={stackOnTop}>
                                        <Icon name="stack" className="size-4 shrink-0" />
                                        {stackOnTopLabel}
                                    </DropdownMenuItem>
                                ) : null}
                            </>
                        ) : null}
                    </DropdownMenuContent>
                </DropdownMenu>
            ) : null}
            {confirmation.dialog}
        </div>
    );
};

const LINK_CLASS = cn(
    'inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 typography-meta transition-colors hover:text-foreground',
    REFERENCE_META_TEXT,
);

type PullLinkProps = {
    pull: RepositoryChangeRequestReference;
    project: SourceBoardProject;
    repository: string | null;
    context: SourceControlReadContext;
    projectOwnsDirectory: (directory: string | undefined) => boolean;
    currentDirectory: string | undefined;
    onLeave?: () => void;
    revision?: string | null;
    writeAccess?: boolean;
};

const useOpenPull = ({ pull, project, repository, context, projectOwnsDirectory, currentDirectory, onLeave, revision = null, writeAccess }: PullLinkProps) => {
    const mobile = useMobileAppActions();
    return (surface: 'diff' | 'walkthrough') => {
        rememberReviewWriteAccess(context, { owner: pull.sourceRepo.owner, name: pull.sourceRepo.repo }, pull.number, writeAccess);
        const source: PullRequestSource = {
            kind: 'pr', number: pull.number, sourceRepo: { owner: pull.sourceRepo.owner, repo: pull.sourceRepo.repo },
            ...(revision ? { revision } : {}),
            linked: context.linked,
        };
        const ui = useUIStore.getState();
        const target = resolvePullLinkTarget({
            projectPath: project.path,
            repository,
            currentDirectory: currentDirectory ?? null,
            owned: Boolean(currentDirectory && projectOwnsDirectory(currentDirectory)),
        });
        if (mobile) {
            if (target.mobileDirectory === currentDirectory) ui.closeMainSurfaces();
            else useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: project.id, directoryOverride: project.path });
            usePullRequestSelectionStore.getState().requestDiff(target.mobileRequestDirectory, source, target.mobileRepository);
            onLeave?.();
            mobile.openChanges();
            return;
        }
        if (currentDirectory) ui.closeMainSurfaces();
        else useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: project.id, directoryOverride: project.path });
        const { panelDirectory, targetDirectory, requestDirectory } = target;
        if (surface === 'diff') {
            usePullRequestSelectionStore.getState().requestDiff(requestDirectory, source);
            ui.openContextPanelTab(panelDirectory, { mode: 'diff', diffScope: 'pr', targetDirectory });
            return;
        }
        useWalkthroughStore.getState().requestTarget(requestDirectory, { source, context });
        ui.openContextPanelTab(panelDirectory, { mode: 'walkthrough', targetDirectory });
    };
};

export const SourceBoardPullLinks: React.FC<PullLinkProps> = (props) => {
    const { t } = useI18n();
    const mobile = useMobileAppActions();
    const diffServing = useChangeRequestDiffServing(props.context.provider);
    const open = useOpenPull(props);
    if (diffServing === 'not-served' || !props.context.primaryRemote) return null;
    return (
        <span className="inline-flex items-center gap-1">
            <Tooltip>
                <TooltipTrigger asChild>
                    <button type="button" className={LINK_CLASS} onClick={() => open('diff')}>
                        <DiffViewIcon className="size-3.5" />
                        {t('sourceBoard.actions.changes')}
                        <Icon name="external-link" className="size-3.5" />
                    </button>
                </TooltipTrigger>
                <TooltipContent sideOffset={6}>{t('contextTooltips.tracker.openChanges')}</TooltipContent>
            </Tooltip>
            {mobile ? null : (
                <Tooltip>
                    <TooltipTrigger asChild>
                        <button type="button" className={LINK_CLASS} onClick={() => open('walkthrough')}>
                            <Icon name="route" className="size-3.5 text-[var(--status-info)]" />
                            {t('walkthrough.action.open')}
                            <Icon name="external-link" className="size-3.5" />
                        </button>
                    </TooltipTrigger>
                    <TooltipContent sideOffset={6}>{t('contextTooltips.tracker.openWalkthrough')}</TooltipContent>
                </Tooltip>
            )}
        </span>
    );
};


export const SourceBoardReviewDraft: React.FC<PullLinkProps> = (props) => {
    const { pull, context } = props;
    const { t } = useI18n();
    const open = useOpenPull(props);
    const target = React.useMemo(() => (pull.state === 'open' ? {
        context,
        provider: context.provider,
        project: { owner: pull.sourceRepo.owner, name: pull.sourceRepo.repo },
        number: pull.number,
        headSha: pull.headSha,
        directory: context.directory,
        writeAccess: props.writeAccess,
    } : null), [context, pull.headSha, pull.number, pull.sourceRepo.owner, pull.sourceRepo.repo, pull.state, props.writeAccess]);
    const review = useChangeRequestReview(target);
    const count = reviewDraftCount(review);
    if (count === 0) return null;
    const login = review?.state?.draft?.comments[0]?.author?.login;
    const label = t(count === 1 ? 'review.board.draft.one' : 'review.board.draft.other', { count });
    return (
        <button type="button" className={LINK_CLASS} onClick={() => open('diff')}>
            {login ? `${login} · ${label}` : label}
        </button>
    );
};

const DISCUSSION_CLOSE_REASONS = ['resolved', 'outdated', 'duplicate'] as const satisfies readonly DiscussionCloseReason[];
const DISCUSSION_CLOSE_KEYS = {
    resolved: 'sourceBoard.discussion.closeResolved',
    outdated: 'sourceBoard.discussion.closeOutdated',
    duplicate: 'sourceBoard.discussion.closeDuplicate',
} as const satisfies Record<DiscussionCloseReason, I18nKey>;
const DISCUSSION_CLOSE_ICONS = {
    resolved: 'chat-check',
    outdated: 'chat-off',
    duplicate: 'file-copy',
} as const satisfies Record<DiscussionCloseReason, IconName>;

const DiscussionStateMenuItems: React.FC<{
    discussion: RepositoryDiscussionReference;
    context: SourceControlReadContext;
    onChanged: () => void;
}> = ({ discussion, context, onChanged }) => {
    const { t } = useI18n();
    const { sourceControl } = useRuntimeAPIs();
    const descriptor = useSourceControlProvider(discussion.provider);
    const label = referenceNumberLabel(discussion, descriptor);
    const change = async (input: { state: 'closed'; reason: DiscussionCloseReason } | { state: 'open' }) => {
        try {
            const base = {
                ...context,
                idempotencyKey: newMutationKey(),
                target: { project: { owner: discussion.sourceRepo.owner, name: discussion.sourceRepo.repo }, number: discussion.number },
            };
            await sourceControl.discussionSetState(input.state === 'closed' ? { ...base, state: 'closed', reason: input.reason } : { ...base, state: 'open' });
            forgetLabelWrite(discussion);
            toast.success(t(input.state === 'closed' ? 'sourceBoard.toast.closed' : 'sourceBoard.toast.reopened', { reference: label }));
        } catch (error) {
            toast.error(
                t(input.state === 'closed' ? 'sourceBoard.toast.closeFailed' : 'sourceBoard.toast.reopenFailed', { reference: label }),
                { description: error instanceof Error ? error.message : String(error) },
            );
        } finally {
            onChanged();
        }
    };
    if (discussion.state !== 'open') {
        return (
            <DropdownMenuItem onSelect={() => void change({ state: 'open' })}>
                <Icon name="arrow-go-back" className="size-4 shrink-0" />
                {t('sourceBoard.discussion.reopen')}
            </DropdownMenuItem>
        );
    }
    return (
        <>
            {DISCUSSION_CLOSE_REASONS.map((reason) => (
                <DropdownMenuItem key={reason} onSelect={() => void change({ state: 'closed', reason })}>
                    <Icon name={DISCUSSION_CLOSE_ICONS[reason]} className="size-4 shrink-0" />
                    {t(DISCUSSION_CLOSE_KEYS[reason])}
                </DropdownMenuItem>
            ))}
        </>
    );
};

export const SourceBoardStateMenuItems: React.FC<{
    item: ReferencePickerItem;
    context: SourceControlReadContext;
    writeAccess?: boolean;
    onChanged: () => void;
}> = ({ item, context, writeAccess, onChanged }) => {
    if (item.source === 'repository' && item.reference.kind === 'discussion') {
        return <DiscussionStateMenuItems discussion={item.reference} context={context} onChanged={onChanged} />;
    }
    return <ItemStateMenuItems item={item} context={context} writeAccess={writeAccess} onChanged={onChanged} />;
};

const ItemStateMenuItems: React.FC<{
    item: ReferencePickerItem;
    context: SourceControlReadContext;
    writeAccess?: boolean;
    onChanged: () => void;
}> = ({ item, context, writeAccess, onChanged }) => {
    const { t } = useI18n();
    const { sourceControl } = useRuntimeAPIs();
    const repositoryItem = item.source === 'repository' && item.reference.kind !== 'discussion' ? item.reference : null;
    const descriptor = useSourceControlProvider(repositoryItem?.provider);
    const nextState = !repositoryItem || repositoryItem.state === 'merged' ? null : repositoryItem.state === 'open' ? 'closed' : 'open';
    const openPull = repositoryItem?.kind === 'pull' && repositoryItem.state === 'open' ? repositoryItem : null;
    const capabilities = useCapabilities(openPull ? context : null);
    const stateLabel = (() => {
        if (!repositoryItem || !nextState) return '';
        if (repositoryItem.kind === 'issue') return t(nextState === 'closed' ? 'sourceBoard.actions.closeIssue' : 'sourceBoard.actions.reopenIssue');
        const term = descriptor.terminology.changeRequest;
        return t(nextState === 'closed' ? `sourceBoard.actions.closePull.${term}` : `sourceBoard.actions.reopenPull.${term}`);
    })();

    const changeState = async (reason?: IssueCloseReason) => {
        if (!repositoryItem || !nextState) return;
        const label = referenceNumberLabel(repositoryItem, descriptor);
        try {
            const payload: SetStateInput = {
                ...context,
                idempotencyKey: newMutationKey(),
                target: { project: { owner: repositoryItem.sourceRepo.owner, name: repositoryItem.sourceRepo.repo }, number: repositoryItem.number },
                state: nextState,
            };
            if (repositoryItem.kind === 'pull') await sourceControl.changeRequestSetState(payload);
            else await sourceControl.issueSetState(reason === undefined ? payload : { ...payload, reason });
            forgetLabelWrite(repositoryItem);
            toast.success(t(nextState === 'closed' ? 'sourceBoard.toast.closed' : 'sourceBoard.toast.reopened', { reference: label }));
        } catch (error) {
            toast.error(
                t(nextState === 'closed' ? 'sourceBoard.toast.closeFailed' : 'sourceBoard.toast.reopenFailed', { reference: label }),
                { description: error instanceof Error ? error.message : String(error) },
            );
        } finally {
            onChanged();
        }
    };

    const markDraft = async (draft: boolean) => {
        if (!openPull) return;
        const label = referenceNumberLabel(openPull, descriptor);
        try {
            const payload: DraftChangeRequestInput = {
                ...context,
                idempotencyKey: newMutationKey(),
                target: { project: { owner: openPull.sourceRepo.owner, name: openPull.sourceRepo.repo }, number: openPull.number },
            };
            if (draft) await sourceControl.changeRequestDraft(payload);
            else await sourceControl.changeRequestReady(payload);
            toast.success(t(draft ? 'sourceBoard.toast.markedDraft' : 'sourceBoard.toast.markedReady', { reference: label }));
        } catch (error) {
            toast.error(t(draft ? 'sourceBoard.toast.markDraftFailed' : 'sourceBoard.toast.markReadyFailed', { reference: label }), { description: error instanceof Error ? error.message : String(error) });
        } finally {
            onChanged();
        }
    };

    const asksCloseReason = writeAccess !== false && repositoryItem?.kind === 'issue' && nextState === 'closed'
        && descriptor.features.issueCloseReason && descriptor.features.issueCloseReasonWrite;

    if (!repositoryItem) return null;
    return (
        <>
            {openPull?.draft && capabilities?.draftChangeRequests ? (
                <DropdownMenuItem onSelect={() => void markDraft(false)}>
                    <Icon name="git-pull-request" className="size-4 shrink-0" />
                    {t('sourceBoard.actions.markReady')}
                </DropdownMenuItem>
            ) : null}
            {openPull && !openPull.draft && capabilities?.draftConversion ? (
                <DropdownMenuItem onSelect={() => void markDraft(true)}>
                    <Icon name="git-pr-draft" className="size-4 shrink-0" />
                    {t('sourceBoard.actions.convertToDraft')}
                </DropdownMenuItem>
            ) : null}
            {asksCloseReason ? (
                <>
                    <DropdownMenuItem onSelect={() => void changeState('completed')}>
                        <Icon name="checkbox-circle" className="size-4 shrink-0" />
                        {t('sourceBoard.actions.closeIssueCompleted')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void changeState('not_planned')}>
                        <Icon name="close-circle" className="size-4 shrink-0" />
                        {t('sourceBoard.actions.closeIssueNotPlanned')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void changeState('duplicate')}>
                        <Icon name="file-copy" className="size-4 shrink-0" />
                        {t('sourceBoard.actions.closeIssueDuplicate')}
                    </DropdownMenuItem>
                </>
            ) : null}
            {nextState && !asksCloseReason ? (
                <DropdownMenuItem onSelect={() => void changeState()}>
                    <Icon name={nextState === 'open' ? 'arrow-go-back' : repositoryItem.kind === 'pull' ? 'git-close-pull-request' : 'checkbox-circle'} className="size-4 shrink-0" />
                    {stateLabel}
                </DropdownMenuItem>
            ) : null}
        </>
    );
};
