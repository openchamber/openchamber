import React from 'react';

import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui';
import { ToolbarTooltipButton } from '@/components/ui/action-toolbar';
import { Icon } from '@/components/icon/Icon';
import { Spinner } from '@/components/ui/spinner';
import { mcpAppThemeContext, useMcpAppBridge } from '@/hooks/useMcpAppBridge';
import { useMcpAppDocument } from '@/hooks/useMcpAppDocument';
import { useTopLayerDialog } from '@/hooks/useTopLayerDialog';
import { isDesktopShell, isVSCodeRuntime } from '@/lib/desktop';
import { getCurrentIntlLocale, useI18n } from '@/lib/i18n';
import {
    MCP_APP_INITIAL_HEIGHT,
    MCP_APP_MAX_HEIGHT,
    MCP_APP_SANDBOX,
    type McpAppDisplayMode,
    type McpAppDocument,
    type McpAppHostContext,
} from '@/lib/mcpApps/host';
import { useMcpAppsEnabled } from '@/lib/mcpApps/useMcpAppsEnabled';
import { mcpAppViews, type McpAppView } from '@/lib/opencode/mcp-apps';
import type { ToolPart } from '@/lib/opencode/model';
import { openExternalUrl, openMailtoUrl } from '@/lib/url';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSessionDirectory } from '@/sync/sync-context';
import { useHtmlRenderTheme } from './useHtmlRenderTheme';

const MAX_REMEMBERED_HEIGHTS = 500;
const rememberedHeights = new Map<string, number>();
const rememberHeight = (id: string, height: number) => {
    rememberedHeights.delete(id);
    rememberedHeights.set(id, height);
    if (rememberedHeights.size > MAX_REMEMBERED_HEIGHTS) {
        const oldest = rememberedHeights.keys().next().value;
        if (oldest !== undefined) rememberedHeights.delete(oldest);
    }
};

const clampHeight = (height: number) => Math.min(Math.max(Math.ceil(height), 0), MCP_APP_MAX_HEIGHT);

const platformOf = (isMobile: boolean): McpAppHostContext['platform'] => {
    if (isMobile) return 'mobile';
    return isDesktopShell() || isVSCodeRuntime() ? 'desktop' : 'web';
};

export function McpAppViews({ part }: { part: ToolPart }) {
    const views = mcpAppViews(part);
    const directory = useSessionDirectory(part.sessionID) ?? null;
    const enabled = useMcpAppsEnabled(directory);
    if (!enabled || !directory || views.length === 0) return null;
    return (
        <>
            {views.map((view) => (
                <McpAppCard key={view.key} view={view} id={`${part.id}:${view.key}`} sessionId={part.sessionID} directory={directory} />
            ))}
        </>
    );
}

type CardProps = { view: McpAppView; id: string; sessionId: string; directory: string };

function McpAppCard({ view: latestView, id, sessionId, directory }: CardProps) {
    const { t } = useI18n();
    const [view] = React.useState(latestView);
    const isMobile = useUIStore((state) => state.isMobile);
    const { load, retry } = useMcpAppDocument(view, directory, sessionId);
    const [height, setHeight] = React.useState(() => rememberedHeights.get(id) ?? MCP_APP_INITIAL_HEIGHT);
    const [displayMode, setDisplayMode] = React.useState<McpAppDisplayMode>('inline');
    const enlarged = displayMode === 'fullscreen';
    const enlargedRef = React.useRef(enlarged);
    enlargedRef.current = enlarged;
    const showInline = React.useCallback(() => setDisplayMode('inline'), []);
    const dialogRef = useTopLayerDialog(enlarged, showInline);

    const handleResize = React.useCallback((next: number) => {
        if (enlargedRef.current) return;
        const clamped = clampHeight(next);
        rememberHeight(id, clamped);
        setHeight(clamped);
    }, [id]);

    const fullscreenAvailable = !isMobile;
    const title = t('chat.mcpApp.title', { server: view.server });
    const document = load.status === 'ready' ? load.document : null;

    return (
        <div className="group/mcp-app my-2" data-mcp-app={view.server}>
            {fullscreenAvailable && document ? (
                <div className="flex h-6 items-center justify-end gap-0.5 opacity-0 transition-opacity duration-150 has-[:focus-visible]:opacity-100 group-hover/mcp-app:opacity-100 pointer-coarse:opacity-100">
                    <ToolbarTooltipButton label={t('chat.mcpApp.fullscreen')} icon="fullscreen" onClick={() => setDisplayMode('fullscreen')} />
                </div>
            ) : null}
            {load.status === 'loading' ? (
                <div className="flex items-center gap-1 typography-meta text-muted-foreground" data-mcp-app-loading="">
                    <Spinner className="size-3.5" aria-hidden />
                    {t('chat.mcpApp.loading', { server: view.server })}
                </div>
            ) : null}
            {load.status === 'failed' ? (
                <div className="flex flex-wrap items-center gap-x-2 typography-meta" role="status" data-mcp-app-failed="">
                    <span className="text-[var(--status-error)]">{t('chat.mcpApp.failed', { server: view.server })}</span>
                    <span className="min-w-0 break-words text-muted-foreground">{load.message ?? t('chat.mcpApp.unsupported')}</span>
                    <Button size="xs" variant="ghost" onClick={retry}>{t('chat.mcpApp.retry')}</Button>
                </div>
            ) : null}
            {document ? (
                <div className="relative" style={enlarged ? { height } : undefined}>
                    {enlarged ? (
                        <div className="oc-tile flex size-full items-center justify-center rounded-lg typography-meta text-muted-foreground">
                            {t('chat.mcpApp.shownLarger')}
                        </div>
                    ) : null}
                    <dialog
                        ref={dialogRef}
                        aria-label={title}
                        className={cn(
                            'max-h-none max-w-none border-0 p-0 text-foreground',
                            enlarged
                                ? 'oc-modal-shadow fixed inset-0 m-auto flex h-[min(85vh,60rem)] w-[min(72rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl bg-background backdrop:bg-surface-overlay/60'
                                : 'static m-0 block h-auto w-full bg-transparent',
                        )}
                    >
                        {enlarged ? (
                            <div className="flex shrink-0 items-center gap-2 px-5 py-4">
                                <h2 className="min-w-0 flex-1 truncate typography-ui-header font-semibold">{title}</h2>
                                <Button size="icon" variant="ghost" className="size-7" aria-label={t('dialog.common.actions.close')} onClick={showInline}>
                                    <Icon name="close" className="size-4" />
                                </Button>
                            </div>
                        ) : null}
                        <div
                            className={cn('relative overflow-hidden', enlarged ? 'mx-5 mb-5 min-h-0 flex-1' : document.border && 'oc-tile rounded-lg')}
                            style={enlarged ? undefined : { height }}
                        >
                            <McpAppFrame
                                document={document}
                                view={view}
                                title={title}
                                sessionId={sessionId}
                                directory={directory}
                                displayMode={displayMode}
                                availableDisplayModes={fullscreenAvailable ? ['inline', 'fullscreen'] : ['inline']}
                                onDisplayMode={setDisplayMode}
                                onResize={handleResize}
                            />
                        </div>
                    </dialog>
                </div>
            ) : null}
        </div>
    );
}

type FrameProps = {
    document: McpAppDocument;
    view: McpAppView;
    title: string;
    sessionId: string;
    directory: string;
    displayMode: McpAppDisplayMode;
    availableDisplayModes: McpAppDisplayMode[];
    onDisplayMode: (mode: McpAppDisplayMode) => void;
    onResize?: (height: number) => void;
};

function McpAppFrame({ document, view, title, sessionId, directory, displayMode, availableDisplayModes, onDisplayMode, onResize }: FrameProps) {
    const { t } = useI18n();
    const renderTheme = useHtmlRenderTheme();
    const isMobile = useUIStore((state) => state.isMobile);
    const frameRef = React.useRef<HTMLIFrameElement>(null);
    const theme = React.useMemo(() => mcpAppThemeContext(renderTheme.appearance, renderTheme.variables), [renderTheme.appearance, renderTheme.variables]);

    useMcpAppBridge(frameRef, {
        document,
        view,
        sessionId,
        directory,
        displayMode,
        theme,
        onDisplayMode,
        onResize,
        context: () => ({
            ...theme,
            availableDisplayModes,
            locale: getCurrentIntlLocale(),
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            platform: platformOf(isMobile),
            deviceCapabilities: { touch: window.matchMedia('(pointer: coarse)').matches, hover: window.matchMedia('(hover: hover)').matches },
        }),
        openLink: (url) => {
            void (url.startsWith('mailto:') ? openMailtoUrl(url) : openExternalUrl(url));
        },
        message: (text) => {
            const current = useSessionUIStore.getState().currentSessionId;
            useInputStore.getState().setPendingInputText(text, 'append', current === sessionId ? null : sessionId);
            toast.success(t('chat.mcpApp.messageAdded', { server: view.server }));
        },
    });

    return (
        <iframe
            ref={frameRef}
            title={title}
            srcDoc={document.html}
            sandbox={MCP_APP_SANDBOX}
            referrerPolicy="no-referrer"
            className="block size-full border-0 bg-transparent"
            style={{ colorScheme: renderTheme.appearance }}
        />
    );
}
