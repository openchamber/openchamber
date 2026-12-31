import React from 'react';
import type { PopupVideoSource } from '@/components/chat/message/types';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { registerCloseTabTarget } from '@/lib/closeTabTarget';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { cachedPoster, extractVideoPoster, useVideoSource, type PosterOwner } from '@/lib/video/poster';
import { useEffectiveDirectory } from './useEffectiveDirectory';

export function useVideoPoster(video: PopupVideoSource, owner: PosterOwner) {
    const source = 'path' in video ? video.path : 'url' in video ? video.url : '';
    const scope = JSON.stringify([getRuntimeKey(), useEffectiveDirectory()]);
    const [result, setResult] = React.useState<{
        owner: PosterOwner; source: string; scope: string; poster: ReturnType<typeof cachedPoster> | null;
    }>();
    const button = React.useRef<HTMLButtonElement>(null);
    const [visible, setVisible] = React.useState(false);
    const poster = result?.owner === owner && result.source === source && result.scope === scope
        ? result.poster : cachedPoster(owner, source, scope);
    const pending = poster === undefined;
    React.useEffect(() => {
        if (!pending || !button.current) return;
        if (!globalThis.IntersectionObserver) {
            setVisible(true);
            return;
        }
        const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
        observer.observe(button.current);
        return () => observer.disconnect();
    }, [pending]);
    const active = pending && visible;
    const { src, loading } = useVideoSource(active ? video : null);
    React.useEffect(() => {
        if (!active || loading) return;
        const controller = new AbortController();
        const task = src ? extractVideoPoster(owner, source, scope, src, controller.signal) : Promise.resolve(null);
        void task.then(value => {
            if (!controller.signal.aborted) setResult({ owner, source, scope, poster: value });
        });
        return () => controller.abort();
    }, [active, owner, source, scope, src, loading]);
    return { button, poster };
}

export function useUnreadableVideoInEditor(video: PopupVideoSource, unreadable: boolean, close: () => void): boolean {
    const editor = React.useContext(RuntimeAPIContext)?.editor;
    const path = unreadable && 'path' in video ? video.path : '';
    React.useEffect(() => {
        if (!editor || !path) return;
        void editor.openFile(path);
        close();
    }, [editor, path, close]);
    return Boolean(editor && path);
}

export function useVideoPreview(video: PopupVideoSource, open: boolean, close: () => void) {
    const directory = useEffectiveDirectory() ?? '';
    const root = React.useRef<HTMLDivElement>(null);
    const prepared = React.useRef<File | null>(null);
    const loading = React.useRef<AbortController | null>(null);
    React.useEffect(() => () => {
        loading.current?.abort();
        loading.current = prepared.current = null;
    }, [video, directory, open]);
    React.useEffect(() => {
        if (open) return registerCloseTabTarget(close, root, 2);
    }, [open, close]);
    return { directory, root, prepared, loading };
}
