import { Icon } from '@/components/icon/Icon';
import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS } from '@/components/ui/mobileHeader';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { VideoPreviewDialog, type VideoPreviewProps } from './VideoPreviewCard';

export function VideoPreviewPhone(props: VideoPreviewProps) {
    const { t } = useI18n();
    return <VideoPreviewDialog {...props} phone header={(name, { close, download, share }) => (
        <div className={cn(MOBILE_HEADER_CLASS, 'oc-window-top shrink-0')}>
            <button type="button" className={MOBILE_HEADER_BUTTON_CLASS} aria-label={t('dialog.common.actions.close')} onClick={close}>
                <Icon name="close" className="size-5" />
            </button>
            <div dir="auto" className={cn(MOBILE_HEADER_TITLE_CLASS, 'min-w-0 flex-1 truncate')}>{name}</div>
            {download && <button type="button" className={MOBILE_HEADER_BUTTON_CLASS} aria-label={t('sidebarFilesTree.menu.download')} onClick={download}>
                <Icon name="download" className="size-5" />
            </button>}
            {share && <button type="button" className={MOBILE_HEADER_BUTTON_CLASS} aria-label={t('chat.imageViewer.share')} onClick={share}>
                <Icon name="share" className="size-5" />
            </button>}
        </div>
    )} />;
}
