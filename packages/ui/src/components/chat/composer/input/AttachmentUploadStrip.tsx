import { Button } from '@/components/ui/button';
import { useWaitingBlink } from '@/hooks/useDurationTicker';
import { formatFileSize } from '@/lib/fileSize';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useAttachmentUploads } from './saveAttachmentsHeldForSend';

export function AttachmentUploadStrip({ draftKey, isMobile }: { draftKey: string | null; isMobile: boolean }) {
    const { t } = useI18n();
    const upload = useAttachmentUploads((uploads) => uploads.get(draftKey));
    const loaded = upload ? Math.max(0, Math.min(upload.loaded, upload.size)) : 0;
    const blink = useWaitingBlink(Boolean(upload) && loaded === 0);
    if (!upload) return null;

    const { filename, size, cancel } = upload;
    const fraction = loaded > 0 && size > 0 ? Math.min(1, loaded / size) : undefined;
    const amount = fraction && size >= 1024 * 1024
        ? `${(loaded / (1024 * 1024)).toFixed(1)}${isMobile ? '/' : ' / '}${formatFileSize(size)}`
        : formatFileSize(size);
    return (
        <div className={cn('relative flex oc-composer-row items-center ps-3 pe-1.5 typography-meta', isMobile ? 'gap-1' : 'gap-2')}>
            <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full bg-[var(--status-info)]', blink)} />
            <span role="status" className="max-w-[32%] truncate">{t('chat.chatInput.uploading')}</span>
            <span dir="auto" className="oc-ui-start-align min-w-0 flex-1 truncate font-mono" title={filename}>{filename}</span>
            <span dir="auto" className="shrink-0 text-muted-foreground tabular-nums">{amount}</span>
            <Button type="button" variant="ghost" size="sm"
                className="typography-meta shrink-0 text-status-error/80 hover:bg-transparent hover:text-status-error"
                onMouseDown={(event) => event.preventDefault()} onClick={cancel}>
                {t('dialog.common.actions.cancel')}
            </Button>
            <div role="progressbar" aria-label={filename} aria-valuenow={fraction === undefined ? undefined : Math.round(fraction * 100)}
                className={cn('absolute inset-x-0 bottom-0 h-0.5 origin-left bg-[var(--status-info)] rtl:origin-right',
                    fraction !== undefined && 'transition-transform duration-100 ease-linear motion-reduce:transition-none')}
                style={{ transform: `scaleX(${fraction ?? 0})` }} />
        </div>
    );
}
