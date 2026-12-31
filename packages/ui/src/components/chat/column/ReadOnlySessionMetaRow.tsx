import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { resolveGlobalSessionDirectory } from '@/stores/useGlobalSessionsStore';
import { useChatColumnActions } from '../chatColumnSession';
import { useIsChildSession, useReadOnlySessionMeta } from './useReadOnlySessionMeta';

type Props = {
  sessionId: string | null;
  directory: string | undefined;
  folderInBanner: boolean;
  archivedSpace: boolean;
  hideReturnToParent?: boolean;
};

const ReadOnlyChildMetaRow: React.FC<Props> = (props) => {
  const { t } = useI18n();
  const { openSession } = useChatColumnActions();
  const meta = useReadOnlySessionMeta(props);
  const parentSession = meta?.parent ?? null;

  const parentTitle = parentSession?.title?.trim() || null;
  const parentLabel = parentTitle || t('chat.container.returnToParent.label');
  const parentAria = parentTitle
    ? t('chat.container.returnToParent.titleNamed', { title: parentTitle })
    : t('chat.container.returnToParent.title');

  const handleOpenParent = React.useCallback(() => {
    if (!parentSession) return;
    openSession(parentSession.id, resolveGlobalSessionDirectory(parentSession));
  }, [openSession, parentSession]);

  if (!meta) return null;
  const { agentName, modelName, effort, branch: branchLabel } = meta;
  const identityText = [agentName, [modelName, effort].filter(Boolean).join(' / ')].filter(Boolean).join(' · ');
  const hasIdentity = Boolean(identityText);
  const hasTrailing = Boolean(branchLabel || parentSession);
  if (!hasIdentity && !hasTrailing) return null;

  return (
    <div
      data-readonly-session-meta=""
      className="@container border-b border-edge"
    >
      <div className="flex min-h-8 pointer-coarse:min-h-10 flex-wrap items-center justify-between gap-x-2.5 gap-y-0.5 py-1 ps-3 pe-2 typography-meta text-muted-foreground @md:h-8 pointer-coarse:@md:h-10 @md:flex-nowrap @md:py-0">
        {hasIdentity ? (
          <span
            dir="auto"
            title={identityText}
            className={
              hasTrailing
                ? 'oc-ui-start-align block min-w-0 basis-full truncate @md:basis-auto @md:flex-1'
                : 'oc-ui-start-align block min-w-0 flex-1 truncate'
            }
          >
            {agentName}
            {agentName && modelName ? <span className="opacity-60">{' · '}</span> : null}
            {modelName}
            {modelName && effort ? (
              <>
                <span className="opacity-60">{' / '}</span>
                <span>{effort}</span>
              </>
            ) : null}
          </span>
        ) : null}
        {hasTrailing ? (
          <div className="flex min-w-0 max-w-full basis-full items-center justify-between gap-2 @md:basis-auto @md:justify-end">
            {branchLabel ? (
              <span
                title={branchLabel}
                className="inline-flex min-w-0 max-w-48 items-center gap-1"
              >
                <Icon name="git-branch" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span dir="ltr" className="truncate">{branchLabel}</span>
              </span>
            ) : null}
            {parentSession ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={handleOpenParent}
                    onMouseDown={(event) => event.preventDefault()}
                    aria-label={parentAria}
                    className={`min-w-0 max-w-48 shrink gap-1 px-1.5 font-normal${branchLabel ? '' : ' -ms-1.5 @md:ms-0'}`}
                  >
                    <Icon name="arrow-left" className="size-3.5 shrink-0" aria-hidden="true" />
                    <span dir="auto" className="oc-ui-start-align truncate">{parentLabel}</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>{parentAria}</TooltipContent>
              </Tooltip>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
};

export const ReadOnlySessionMetaRow: React.FC<Props> = (props) => (
  useIsChildSession(props.sessionId, props.directory) ? <ReadOnlyChildMetaRow {...props} /> : null
);
