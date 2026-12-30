import { Icon } from '@/components/icon/Icon';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import type { ContextPartPayload } from '@/lib/messages/contextParts';
import { INTERACTIVE_REFERENCE_CHIP_CLASS, REFERENCE_CHIP_LABEL_CLASS } from '@/lib/messages/inlineMessageLinks';
import { useOpenReceivedPage } from './openReceivedPage';

export function ReceivedPagePill({ payload }: { payload: Extract<ContextPartPayload, { kind: 'shared-page' }> }) {
  const { t } = useI18n();
  const open = useOpenReceivedPage();
  const title = payload.title || t('chat.sharedPage.chip.label', { host: payload.host });
  return (
    <button
      type="button"
      data-component="received-page-pill"
      className={INTERACTIVE_REFERENCE_CHIP_CLASS}
      style={{ minHeight: 0, minWidth: 0 }}
      title={title}
      disabled={!payload.receivedId || isVSCodeRuntime()}
      onClick={(event) => {
        event.stopPropagation();
        if (payload.receivedId) open(payload.receivedId, title);
      }}
    >
      <Icon name="pages" className="h-[1.1em] w-[1.1em] shrink-0" />
      <span dir="auto" className={REFERENCE_CHIP_LABEL_CLASS}>{title}</span>
    </button>
  );
}
