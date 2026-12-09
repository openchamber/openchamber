import React from 'react';
import { appVersion } from '@/lib/appVersion';
import { withMcpAppErrorDetail } from '@/lib/mcpApps/errors';
import {
    MCP_APP_MAX_HEIGHT,
    createMcpAppBridge,
    mcpAppStyleVariables,
    readMcpAppMessage,
    type McpAppContainerDimensions,
    type McpAppDisplayMode,
    type McpAppDocument,
    type McpAppHost,
    type McpAppHostContext,
} from '@/lib/mcpApps/host';
import { callMcpAppTool, readMcpAppResource } from '@/lib/opencode/mcp-app-calls';
import type { McpAppView } from '@/lib/opencode/mcp-apps';

type Bridge = ReturnType<typeof createMcpAppBridge>;

export type McpAppBridgeOptions = {
    document: McpAppDocument;
    view: McpAppView;
    sessionId: string;
    directory: string;
    displayMode: McpAppDisplayMode;
    context: () => Omit<McpAppHostContext, 'displayMode' | 'containerDimensions'>;
    theme: Pick<McpAppHostContext, 'theme' | 'styles'>;
    openLink: McpAppHost['openLink'];
    message: McpAppHost['message'];
    onDisplayMode: (mode: McpAppDisplayMode) => void;
    onResize?: (height: number) => void;
};

const measure = (frame: HTMLIFrameElement | null, displayMode: McpAppDisplayMode, previous: McpAppContainerDimensions): McpAppContainerDimensions => {
    if (!frame) return previous;
    const width = Math.round(frame.clientWidth);
    return displayMode === 'inline' ? { width, maxHeight: MCP_APP_MAX_HEIGHT } : { width, height: Math.round(frame.clientHeight) };
};

const interactedWith = (frame: HTMLIFrameElement | null): boolean => (
    frame !== null && document.activeElement === frame && (!navigator.userActivation || navigator.userActivation.isActive)
);

export function useMcpAppBridge(frameRef: React.RefObject<HTMLIFrameElement | null>, options: McpAppBridgeOptions): void {
    const optionsRef = React.useRef(options);
    optionsRef.current = options;
    const bridgeRef = React.useRef<Bridge | null>(null);
    const dimensionsRef = React.useRef<McpAppContainerDimensions>({});
    const { document: appDocument, view, sessionId, directory, displayMode } = options;
    const displayModeRef = React.useRef(displayMode);
    displayModeRef.current = displayMode;

    React.useEffect(() => {
        const abort = new AbortController();
        const { server } = view;
        const target = { directory, sessionID: sessionId, server };
        dimensionsRef.current = measure(frameRef.current, displayModeRef.current, dimensionsRef.current);
        const bridge = createMcpAppBridge({
            document: appDocument,
            view,
            post: (message) => frameRef.current?.contentWindow?.postMessage(message, '*'),
            host: {
                call: (name, args) => callMcpAppTool({ ...target, name, arguments: args }, abort.signal).catch(withMcpAppErrorDetail),
                read: (uri) => readMcpAppResource({ ...target, uri }, abort.signal).catch(withMcpAppErrorDetail),
                openLink: (url) => optionsRef.current.openLink(url),
                message: (text) => optionsRef.current.message(text),
                requestDisplayMode: (mode) => {
                    if (mode === 'pip') return displayModeRef.current;
                    optionsRef.current.onDisplayMode(mode);
                    return mode;
                },
                resize: (height) => optionsRef.current.onResize?.(height),
                log: (level, data) => console.debug(`[mcp-app:${server}] ${level}`, data),
                context: () => ({ ...optionsRef.current.context(), displayMode: displayModeRef.current, containerDimensions: dimensionsRef.current }),
                userActivated: () => interactedWith(frameRef.current),
                version: appVersion(),
            },
        });
        bridgeRef.current = bridge;
        const handleMessage = (event: MessageEvent) => {
            const frame = frameRef.current;
            if (!frame || event.source !== frame.contentWindow) return;
            const message = readMcpAppMessage(event);
            if (message) void bridge.receive(message);
        };
        window.addEventListener('message', handleMessage);
        return () => {
            window.removeEventListener('message', handleMessage);
            bridge.teardown();
            bridgeRef.current = null;
            abort.abort();
        };
    }, [appDocument, directory, frameRef, sessionId, view]);

    React.useLayoutEffect(() => () => bridgeRef.current?.teardown(), []);

    const { theme, styles } = options.theme;
    const announcedTheme = React.useRef({ theme, styles });
    React.useEffect(() => {
        if (announcedTheme.current.theme === theme && announcedTheme.current.styles === styles) return;
        announcedTheme.current = { theme, styles };
        bridgeRef.current?.contextChanged({ theme, styles });
    }, [styles, theme]);

    const announcedMode = React.useRef(displayMode);
    React.useEffect(() => {
        if (announcedMode.current === displayMode) return;
        announcedMode.current = displayMode;
        dimensionsRef.current = measure(frameRef.current, displayMode, dimensionsRef.current);
        bridgeRef.current?.contextChanged({ displayMode, containerDimensions: dimensionsRef.current });
    }, [displayMode, frameRef]);

    React.useEffect(() => {
        const frame = frameRef.current;
        if (!frame) return;
        const observer = new ResizeObserver(() => {
            const next = measure(frame, displayModeRef.current, dimensionsRef.current);
            const previous = dimensionsRef.current;
            if (next.width === previous.width && next.height === previous.height) return;
            dimensionsRef.current = next;
            bridgeRef.current?.contextChanged({ containerDimensions: next });
        });
        observer.observe(frame);
        return () => observer.disconnect();
    }, [frameRef]);
}

export const mcpAppThemeContext = (appearance: string, variables: Record<string, string>): Pick<McpAppHostContext, 'theme' | 'styles'> => ({
    theme: appearance === 'dark' ? 'dark' : 'light',
    styles: { variables: mcpAppStyleVariables(variables) },
});
