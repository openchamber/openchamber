import React from 'react';
import { toast } from '@/components/ui';
import { ToolbarTooltipButton } from '@/components/ui/action-toolbar';
import { FileTypeIcon } from '@/components/icons/FileTypeIcon';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useUnreadableVideoInEditor, useVideoPreview } from '@/hooks/useVideoPreview';
import { usePreviewDismissLayer } from '@/hooks/usePreviewDismissLayer';
import type { ToolPreviewLifecycle } from '@/hooks/useToolPreviewOverlayState';
import { useI18n } from '@/lib/i18n';
import { formatFileSize } from '@/lib/fileSize';
import { shareFileFromNativeApp } from '@/lib/nativeFileShare';
import { pictureDisplayName } from '@/lib/pictureActions';
import { getClientPlatform } from '@/lib/platform';
import { readVideoFile, useVideoSource, videoDuration } from '@/lib/video/poster';
import { MAX_SAVED_ATTACHMENT_BYTES } from '@/sync/input-store';
import { saveFile } from './parts/saveFile';
import type { PopupVideoSource } from './types';

export type VideoPreviewProps = ToolPreviewLifecycle & {
    open: boolean;
    title: string;
    video: PopupVideoSource;
    size?: number;
    onOpenChange: (open: boolean) => void;
    footer?: (player: React.RefObject<HTMLVideoElement | null>) => React.ReactNode;
};

type Actions = { close: () => void; download?: () => void; share?: () => void };

function useVideoActions(video: PopupVideoSource, title: string, open: boolean, close: () => void) {
    const { t } = useI18n();
    const { directory, root, prepared, loading } = useVideoPreview(video, open, close);
    const platform = getClientPlatform();

    const run = async (share: boolean) => {
        if (!open || loading.current) return;
        const controller = new AbortController();
        loading.current = controller;
        try {
            let file = prepared.current;
            if (!file) {
                const blob = 'file' in video ? video.file : await readVideoFile(video, directory, controller.signal);
                if (controller.signal.aborted) return;
                file = new File([blob], title, { type: blob.type });
                if (share && navigator.userActivation?.isActive === false) {
                    prepared.current = file;
                    toast.info(t('chat.videoViewer.share.ready'));
                    return;
                }
            }
            if (share) await shareFileFromNativeApp(file);
            else await saveFile(file);
        } catch (error) {
            if (!controller.signal.aborted && !(error instanceof DOMException && error.name === 'AbortError')) {
                toast.error(share ? t('chat.videoViewer.share.failed') : t('fileDownloads.toast.failedTitle', { name: title }));
            }
        } finally {
            if (loading.current === controller) loading.current = null;
        }
    };
    const canShare = platform === 'android' || navigator.canShare?.({ files: ['file' in video ? video.file : new File([], title, { type: 'video/mp4' })] });
    return {
        root,
        download: platform === 'vscode' ? undefined : () => void run(false),
        share: canShare ? () => void run(true) : undefined,
    };
}

function VideoPlayer({ video, title, player, setDuration, close }: Pick<VideoPreviewProps, 'video' | 'title'> & {
    player: React.RefObject<HTMLVideoElement | null>;
    setDuration: (value: string) => void;
    close: () => void;
}) {
    const { t } = useI18n();
    const asset = useVideoSource(video, MAX_SAVED_ATTACHMENT_BYTES);
    const unreadable = !asset.loading && !asset.src;
    const inEditor = useUnreadableVideoInEditor(video, unreadable, close);
    const [failed, setFailed] = React.useState(false);
    const resume = React.useRef<{ time: number; rate: number; playing: boolean } | null>(null);
    const lastRenew = React.useRef(0);
    const attachPlayer = React.useCallback((element: HTMLVideoElement | null) => {
        player.current = element;
        return () => {
            element?.pause();
            player.current = null;
        };
    }, [player]);
    if (inEditor) return null;
    if (failed || unreadable) {
        return <p role="status" className="p-6 text-center typography-ui-label">{t('filesView.artifact.media.unplayable')}</p>;
    }
    return (
        <video ref={attachPlayer} aria-label={title} src={asset.src || undefined} controls playsInline preload="metadata"
            className="max-h-full w-full object-contain"
            onLoadedMetadata={({ currentTarget }) => {
                if (Number.isFinite(currentTarget.duration)) setDuration(videoDuration(currentTarget.duration));
                const saved = resume.current;
                if (!saved) return;
                resume.current = null;
                currentTarget.currentTime = saved.time;
                currentTarget.playbackRate = saved.rate;
                if (saved.playing) void currentTarget.play().catch(() => {});
            }}
            onError={({ currentTarget }) => {
                if (!('renew' in asset) || Date.now() - lastRenew.current < 10000) {
                    setFailed(true);
                    return;
                }
                lastRenew.current = Date.now();
                resume.current = { time: currentTarget.currentTime, rate: currentTarget.playbackRate, playing: !currentTarget.paused };
                void asset.renew().then(next => {
                    if (!next || next === asset.src) setFailed(true);
                }, () => setFailed(true));
            }}
        />
    );
}

export function VideoPreviewDialog({ open, video, title, onOpenChange, onOpenChangeComplete, returnFocus, footer, phone, header }: VideoPreviewProps & {
    phone: boolean;
    header: (name: string, actions: Actions, duration: string) => React.ReactNode;
}) {
    const { t } = useI18n();
    const name = pictureDisplayName(title) ?? t('chat.modelControls.modality.video');
    const player = React.useRef<HTMLVideoElement>(null);
    const [duration, setDuration] = React.useState('');
    const close = React.useCallback(() => onOpenChange(false), [onOpenChange]);
    const { root, ...actions } = useVideoActions(video, name, open, close);
    usePreviewDismissLayer(open, onOpenChange);
    return (
        <Dialog open={open} onOpenChange={onOpenChange} onOpenChangeComplete={onOpenChangeComplete}>
            <DialogContent ref={root} aria-label={name} showCloseButton={false} fullWindow={phone}
                data-video-viewer={phone ? 'phone' : 'card'}
                layerClassName={phone ? 'items-start p-0 z-[70]' : 'z-[70]'}
                backdropProps={{ className: 'z-[70]' }} finalFocus={() => returnFocus ?? true}
                className={phone
                    ? 'oc-side-safe-area h-full max-w-none gap-0 overflow-clip rounded-none px-0 pt-[var(--oc-mobile-header-top)] pb-[var(--oc-safe-area-bottom)]'
                    : 'max-w-4xl gap-2 overflow-clip rounded-xl p-3'}>
                {header(name, { ...actions, close }, duration)}
                <div className={phone ? 'flex min-h-0 flex-1 items-center' : 'flex min-h-0 items-center overflow-hidden rounded-lg'}>
                    {open && <VideoPlayer video={video} title={name} player={player} setDuration={setDuration} close={close} />}
                </div>
                {open && footer?.(player)}
            </DialogContent>
        </Dialog>
    );
}

export function VideoPreviewCard(props: VideoPreviewProps) {
    const { t } = useI18n();
    return <VideoPreviewDialog {...props} phone={false} header={(name, { close, download, share }, duration) => (
        <div className="flex shrink-0 items-center gap-0.5">
            <FileTypeIcon filePath={name} className="me-1 size-4 shrink-0" />
            <div dir="auto" className="me-2 min-w-0 truncate typography-ui-header font-semibold" title={name}>{name}</div>
            <span dir="auto" className="me-1 flex-1 whitespace-nowrap text-muted-foreground typography-meta tabular-nums">
                {[formatFileSize(props.size), duration].filter(Boolean).join(' · ')}
            </span>
            {download && <ToolbarTooltipButton label={t('sidebarFilesTree.menu.download')} icon="download" onClick={download} />}
            {share && <ToolbarTooltipButton label={t('chat.imageViewer.share')} icon="share" onClick={share} />}
            <ToolbarTooltipButton label={t('dialog.common.actions.close')} icon="close" onClick={close} />
        </div>
    )} />;
}
