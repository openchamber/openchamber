import React from 'react';
import { mcpAppDocument, type McpAppDocument } from '@/lib/mcpApps/host';
import { mcpAppErrorDetail } from '@/lib/mcpApps/errors';
import { readMcpAppResource } from '@/lib/opencode/mcp-app-calls';
import type { McpAppView } from '@/lib/opencode/mcp-apps';

export type McpAppLoad =
    | { status: 'loading' }
    | { status: 'ready'; document: McpAppDocument }
    | { status: 'failed'; message: string | null };

export function useMcpAppDocument(view: McpAppView, directory: string, sessionId: string) {
    const [attempt, setAttempt] = React.useState(0);
    const [load, setLoad] = React.useState<McpAppLoad>({ status: 'loading' });
    const { server, resourceUri } = view;

    React.useEffect(() => {
        const controller = new AbortController();
        setLoad({ status: 'loading' });
        readMcpAppResource({ directory, sessionID: sessionId, server, uri: resourceUri }, controller.signal).then(
            (content) => {
                if (controller.signal.aborted) return;
                const document = mcpAppDocument(content, resourceUri);
                setLoad(document ? { status: 'ready', document } : { status: 'failed', message: null });
            },
            (error: Error) => {
                if (!controller.signal.aborted) setLoad({ status: 'failed', message: mcpAppErrorDetail(error) });
            },
        );
        return () => controller.abort();
    }, [attempt, directory, resourceUri, server, sessionId]);

    const retry = React.useCallback(() => setAttempt((value) => value + 1), []);
    return { load, retry };
}
