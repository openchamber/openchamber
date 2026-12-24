import { useStore } from 'zustand';
import { Button } from '@/components/ui/button';
import { useWaitingBlink } from '@/hooks/useDurationTicker';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { VideoOffer } from './useComposerFileIntake';

type Props = {
    offer: VideoOffer;
    isMobile: boolean;
    radius: string;
};

export function AttachmentDownscaleRow({ offer, isMobile, radius }: Props) {
    const { t } = useI18n();
    const fraction = useStore(offer.progress);
    const choosing = fraction === null;
    const blink = useWaitingBlink(!choosing);
    const { file, target, attachOriginal, compress, cancel } = offer;
    const limit = target.bytes / (1024 * 1024);
    const filename = <span dir="auto" title={file.name} className="oc-ui-start-align min-w-0 truncate font-mono">{file.name}</span>;
    const cancelButton = (
        <Button variant="ghost" size={choosing ? 'default' : 'sm'}
            className={cn('text-status-error/80 hover:bg-transparent hover:text-status-error', !choosing && 'typography-meta')}
            onClick={cancel}>
            {t('dialog.common.actions.cancel')}
        </Button>
    );
    return (
        <div className={cn('relative flex typography-meta', choosing
            ? 'flex-col gap-2 bg-[var(--status-warning-background)] px-3 py-2'
            : ['oc-composer-row items-center ps-3 pe-1.5', isMobile ? 'gap-1' : 'gap-2'])}
            style={{ borderStartStartRadius: radius, borderStartEndRadius: radius }}
            onMouseDown={(event) => event.preventDefault()}>
            {choosing ? (
                <>
                    <div className="flex flex-wrap items-baseline gap-x-1.5">
                        {filename}
                        <span className="text-muted-foreground tabular-nums">
                            {t(attachOriginal ? 'chat.downscale.directLimit' : 'chat.downscale.uploadLimit', {
                                size: Math.ceil(file.size / (1024 * 1024)), limit,
                            })}
                        </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button className="h-auto min-h-8 max-w-full whitespace-normal py-1" onClick={compress}>
                            {t('chat.downscale.compress', { size: Math.round(limit * 0.85), resolution: target.resolution })}
                        </Button>
                        {attachOriginal && (
                            <Button variant="ghost" onClick={attachOriginal}>
                                {t('chat.downscale.original')}
                            </Button>
                        )}
                        {cancelButton}
                    </div>
                </>
            ) : (
                <>
                    <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full bg-[var(--status-info)]', blink)} />
                    <span role="status" className="max-w-[32%] shrink-0 truncate">{t('chat.downscale.working')}</span>
                    {filename}
                    <span dir="auto" className="ms-auto shrink-0 text-muted-foreground tabular-nums">{Math.round(fraction * 100)}%</span>
                    {cancelButton}
                    <div role="progressbar" aria-label={file.name} aria-valuenow={Math.round(fraction * 100)}
                        className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-[var(--status-info)] transition-transform duration-100 ease-linear motion-reduce:transition-none rtl:origin-right"
                        style={{ transform: `scaleX(${fraction})` }} />
                </>
            )}
        </div>
    );
}
