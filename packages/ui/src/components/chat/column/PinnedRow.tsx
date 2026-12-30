import React from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';

import { useMobileAppActions } from '@/apps/mobileAppContext';
import { Icon } from '@/components/icon/Icon';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { MobileSheetRow } from '@/components/ui/MobileSheetList';
import { useWaitingBlink } from '@/hooks/useDurationTicker';
import { useI18n } from '@/lib/i18n';
import { openMobileWorkspaceAfterLeave } from '@/lib/mobileWorkspaceTabs';
import { resolveProjectContextId } from '@/lib/projectContextApi';
import { readMessageFocusInFlight, subscribeMessageFocusStatus } from '@/lib/router/messageFocus';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { cn } from '@/lib/utils';
import { writeSessionKnowledgePin } from '@/stores/useSessionKnowledgeStore';
import { useUIStore } from '@/stores/useUIStore';
import { setContextObligatoryMessage } from '@/sync/session-actions';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSyncRuntime } from '@/sync/sync-context';
import type { PinnedMessageLabel } from '@/hooks/usePinnedMessageLabels';
import { usePinnedRowItems } from '@/hooks/usePinnedRowItems';
import { CHAT_STRIP_BUTTON_CLASS, chatStripClass } from './chatStrip';
import { collapsedPinnedRowItem, pinnedNoteLabel, pinnedRowAction, type PinnedRowItem } from './pinnedRowItems';

const itemLabel = (
  item: PinnedRowItem,
  labels: ReadonlyMap<string, PinnedMessageLabel>,
  unavailable: string,
): string | null => {
  if (item.kind === 'note') return pinnedNoteLabel(item.body);
  if (item.kind === 'plan') return item.title;
  const label = labels.get(item.messageId);
  if (label?.text) return label.text;
  return label?.state === 'ready' || label?.state === 'failed' ? unavailable : null;
};

const LabelPlaceholder: React.FC = () => {
  const blink = useWaitingBlink(true);
  return <span aria-hidden="true" className={cn('inline-block h-2 w-28 max-w-[40%] rounded-full bg-foreground/15 align-middle', blink)} />;
};

const CONTROL_CLASS = 'flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-md px-2 typography-meta text-muted-foreground touch-manipulation transition-colors hover:text-foreground focus-visible:text-foreground active:text-foreground disabled:opacity-50';

type SheetProps = {
  items: readonly PinnedRowItem[];
  labels: ReadonlyMap<string, PinnedMessageLabel>;
  canUnpin: boolean;
  onReveal: (messageId: string) => void;
  onOpenNote: (noteId: string) => void;
  onOpenPlan: (planId: string, title: string) => void;
  onUnpin: (item: PinnedRowItem) => Promise<void>;
};

const PinnedSheetList: React.FC<SheetProps> = ({ items, labels, canUnpin, onReveal, onOpenNote, onOpenPlan, onUnpin }) => {
  const { t } = useI18n();
  const unavailable = t('chat.workStatus.pinned.unavailable');
  const [pending, setPending] = React.useState<ReadonlySet<string>>(() => new Set());

  const unpin = (item: PinnedRowItem) => {
    if (pending.has(item.key)) return;
    setPending((current) => new Set(current).add(item.key));
    void onUnpin(item).finally(() => {
      setPending((current) => {
        const next = new Set(current);
        next.delete(item.key);
        return next;
      });
    });
  };

  return (
    <ul className="flex flex-col">
      {items.map((item) => {
        const text = itemLabel(item, labels, unavailable);
        const name = text ?? unavailable;
        const action = pinnedRowAction(item);
        const opensNoteBeside = item.kind === 'note' && action.type === 'reveal';
        const run = () => {
          if (action.type === 'reveal') onReveal(action.messageId);
          else if (action.type === 'note') onOpenNote(action.noteId);
          else onOpenPlan(action.planId, name);
        };
        return (
          <li key={item.key}>
            <MobileSheetRow
              meta={item.kind === 'plan'
                ? t('chat.workStatus.breakdown.pinnedPlan')
                : item.kind === 'note' && !opensNoteBeside ? t('chat.workStatus.breakdown.pinnedNote') : undefined}
              aria-label={action.type === 'reveal'
                ? t('chat.pinnedRow.revealAria', { label: name })
                : action.type === 'note'
                  ? t('chat.pinnedRow.openNoteAria', { label: name })
                  : t('chat.workStatus.linkedPlans.open', { title: name })}
              onClick={run}
              action={opensNoteBeside || canUnpin ? (
                <>
                  {opensNoteBeside ? (
                    <button
                      type="button"
                      className={CONTROL_CLASS}
                      aria-label={t('chat.pinnedRow.openNoteAria', { label: name })}
                      onClick={() => onOpenNote(item.noteId)}
                    >
                      {t('chat.pinnedRow.openNote')}
                    </button>
                  ) : null}
                  {canUnpin ? (
                    <button
                      type="button"
                      className={CONTROL_CLASS}
                      disabled={pending.has(item.key)}
                      aria-label={t('chat.pinnedRow.unpinAria', { label: name })}
                      onClick={() => unpin(item)}
                    >
                      <Icon name="pushpin-2-fill" className="size-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </>
              ) : undefined}
            >
              {text === null
                ? <LabelPlaceholder />
                : <span dir="auto" className="block truncate oc-ui-start-align font-normal">{text}</span>}
            </MobileSheetRow>
          </li>
        );
      })}
    </ul>
  );
};

type Props = {
  sessionId: string | null;
  directory: string | undefined;
  carriesDraft: boolean;
  canUnpin: boolean;
  onReveal: (messageId: string) => void;
  countSlot?: HTMLElement | null;
};

export const PinnedRow: React.FC<Props & { draftOpen: boolean }> = ({ draftOpen, ...props }) => {
  const { runtimeKey } = useSyncRuntime();
  const identity = draftOpen || props.carriesDraft ? 'draft' : props.sessionId ?? '';
  return <PinnedRowView key={`${runtimeKey}\u0000${identity}`} {...props} />;
};

const PinnedRowView: React.FC<Props> = ({ sessionId, directory, carriesDraft, canUnpin, onReveal, countSlot = null }) => {
  const { t } = useI18n();
  const mobile = useUIStore((state) => state.isMobile);
  const mobileApp = useMobileAppActions();
  const [sheet, setSheet] = React.useState({ open: false, openings: 0 });
  const { items, labels, project } = usePinnedRowItems({
    sessionId, directory, readAllLabels: sheet.open, retry: sheet.openings, carriesDraft,
  });
  const revealing = React.useSyncExternalStore(
    subscribeMessageFocusStatus,
    () => readMessageFocusInFlight(sessionId) !== null,
    () => false,
  );
  const close = React.useCallback(() => setSheet((current) => ({ ...current, open: false })), []);

  const openNote = React.useCallback((noteId: string) => {
    close();
    const contextId = project ? resolveProjectContextId(project) : null;
    const opening = contextId ? openMobileWorkspaceAfterLeave({ tab: 'notes' }) : null;
    if (!contextId || !opening) return;
    const runtimeKey = getRuntimeKey();
    const asked = useSessionUIStore.getState();
    void opening.then((opened) => {
      const now = useSessionUIStore.getState();
      if (!opened || runtimeKey !== getRuntimeKey()) return;
      if (now.currentSessionId !== asked.currentSessionId || now.newSessionDraft.open !== asked.newSessionDraft.open) return;
      useUIStore.getState().requestProjectKnowledgeNote(contextId, noteId);
    });
  }, [close, project]);

  const openPlan = React.useCallback((planId: string, title: string) => {
    close();
    if (project) mobileApp?.openPlan({ id: planId, title, projectRef: project });
  }, [close, mobileApp, project]);

  const reveal = React.useCallback((messageId: string) => {
    close();
    onReveal(messageId);
  }, [close, onReveal]);

  const unpin = React.useCallback(async (item: PinnedRowItem) => {
    if (item.kind === 'message') {
      if (!sessionId) return;
      await setContextObligatoryMessage(sessionId, directory, { id: item.messageId, createdAt: 0, role: 'user' }, false)
        .catch(() => { toast.error(t('chat.workStatus.pinned.unpinFailed')); });
      return;
    }
    const kind = item.kind;
    const id = item.kind === 'note' ? item.noteId : item.planId;
    if (!sessionId) {
      useSessionUIStore.getState().setDraftProjectContextPin(kind, id, false);
      return;
    }
    const unpinned = directory ? await writeSessionKnowledgePin(directory, sessionId, kind, id, false) : false;
    if (!unpinned) toast.error(t(kind === 'note' ? 'chat.pinnedRow.unpinNoteFailed' : 'chat.pinnedRow.unpinPlanFailed'));
  }, [directory, sessionId, t]);

  const collapsed = collapsedPinnedRowItem(items);
  if (!collapsed) {
    if (sheet.open) close();
    return null;
  }
  const label = itemLabel(collapsed, labels, t('chat.workStatus.pinned.unavailable'));
  const count = t('chat.pinnedRow.count', { count: items.length });

  const openSheet = () => setSheet((current) => ({ open: true, openings: current.openings + 1 }));
  const mark = revealing
    ? <Icon name="loader-4" className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
    : <Icon name="pushpin" className="size-3.5 shrink-0" aria-hidden="true" />;

  return (
    <>
      {countSlot ? createPortal(
        <button
          type="button"
          data-pinned-row=""
          aria-haspopup="dialog"
          aria-expanded={sheet.open}
          aria-label={count}
          onClick={openSheet}
          className={cn(CHAT_STRIP_BUTTON_CLASS, 'flex min-w-9 shrink-0 items-center justify-center gap-1 tabular-nums')}
        >
          {mark}
          <span aria-hidden="true">{items.length}</span>
        </button>,
        countSlot,
      ) : <div data-chat-strip="" data-pinned-row="" className={chatStripClass(mobile)}>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={sheet.open}
          onClick={openSheet}
          className={cn(CHAT_STRIP_BUTTON_CLASS, 'flex w-full items-center gap-1.5 text-start')}
        >
          {mark}
          <span className="sr-only">{t('chat.pinnedRow.title')}</span>
          {label === null
            ? <LabelPlaceholder />
            : <span dir="auto" className="min-w-0 flex-1 truncate oc-ui-start-align">{label}</span>}
          {items.length > 1 ? (
            <span className="ms-auto shrink-0 ps-1 typography-micro tabular-nums" title={count}>
              <span aria-hidden="true">{items.length}</span>
              <span className="sr-only">{count}</span>
            </span>
          ) : null}
        </button>
      </div>}
      <MobileOverlayPanel open={sheet.open} title={t('chat.pinnedRow.title')} onClose={close}>
        <PinnedSheetList
          items={items}
          labels={labels}
          canUnpin={canUnpin}
          onReveal={reveal}
          onOpenNote={openNote}
          onOpenPlan={openPlan}
          onUnpin={unpin}
        />
      </MobileOverlayPanel>
    </>
  );
};
