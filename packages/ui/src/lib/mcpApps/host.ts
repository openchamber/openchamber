import { z } from 'zod';
import { SANDBOX_STORAGE_SCRIPT } from '@/lib/browser/sandboxStorage';
import type { JsonValue, McpAppCallResult, McpAppResource } from '@/lib/opencode/model';
import type { McpAppToolResult, McpAppView } from '@/lib/opencode/mcp-apps';

export const MCP_APP_PROTOCOL = '2026-01-26';

export const MCP_APP_MAX_HEIGHT = 640;

export const MCP_APP_INITIAL_HEIGHT = 160;

export const MCP_APP_SANDBOX = 'allow-scripts allow-forms';

export type McpAppDisplayMode = 'inline' | 'fullscreen' | 'pip';

export type McpAppCsp = {
    connectDomains: string[];
    resourceDomains: string[];
    frameDomains: string[];
    baseUriDomains: string[];
};

export type McpAppDocument = {
    html: string;
    border: boolean;
    csp: McpAppCsp;
};

export type McpAppContainerDimensions = { width?: number; maxWidth?: number; height?: number; maxHeight?: number };

export type McpAppHostContext = {
    theme: 'light' | 'dark';
    styles: { variables: Record<string, string> };
    displayMode: McpAppDisplayMode;
    availableDisplayModes: McpAppDisplayMode[];
    containerDimensions: McpAppContainerDimensions;
    locale: string;
    timeZone: string;
    platform: 'web' | 'desktop' | 'mobile';
    deviceCapabilities: { touch: boolean; hover: boolean };
};

export type McpAppHost = {
    call: (name: string, args: Record<string, JsonValue>) => Promise<McpAppCallResult>;
    read: (uri: string) => Promise<McpAppResource>;
    openLink: (url: string) => void;
    message: (text: string) => void;
    requestDisplayMode: (mode: McpAppDisplayMode) => McpAppDisplayMode;
    resize: (height: number) => void;
    log: (level: string, data: JsonValue) => void;
    context: () => McpAppHostContext;
    userActivated: () => boolean;
    version: string;
};

type RequestId = string | number;

export type McpAppNotificationParams =
    | { arguments: McpAppView['input'] }
    | McpAppToolResult
    | Partial<McpAppHostContext>
    | { reason: string };

export type McpAppOutgoing =
    | { jsonrpc: '2.0'; id: RequestId; result: object }
    | { jsonrpc: '2.0'; id: RequestId; error: { code: number; message: string } }
    | { jsonrpc: '2.0'; id?: RequestId; method: string; params: McpAppNotificationParams };

const messageSchema = z.object({
    jsonrpc: z.literal('2.0'),
    id: z.union([z.string(), z.number()]).optional(),
    method: z.string(),
    params: z.unknown().optional(),
});

export type McpAppMessage = z.infer<typeof messageSchema>;

export const readMcpAppMessage = (event: MessageEvent): McpAppMessage | null => {
    const parsed = messageSchema.safeParse(event.data);
    return parsed.success ? parsed.data : null;
};

const displayModeSchema = z.enum(['inline', 'fullscreen', 'pip']);
const initializeSchema = z.object({
    protocolVersion: z.string().optional().catch(undefined),
    appCapabilities: z.object({ availableDisplayModes: z.array(z.string()).optional().catch(undefined) }).optional().catch(undefined),
}).catch({});
const toolCallSchema = z.object({ name: z.string().min(1), arguments: z.record(z.string(), z.json()).optional() });
const readSchema = z.object({ uri: z.string().min(1) });
const linkSchema = z.object({ url: z.string() });
const sizeSchema = z.object({ height: z.number().finite().optional(), width: z.number().finite().optional() });
const displayModeRequestSchema = z.object({ mode: displayModeSchema });
const textBlockSchema = z.object({ type: z.literal('text'), text: z.string() });
const messageRequestSchema = z.object({
    role: z.literal('user'),
    content: z.union([textBlockSchema, z.array(z.unknown())]),
});
const logSchema = z.object({ level: z.string().catch('info'), data: z.json().catch(null) }).catch({ level: 'info', data: null });

class McpAppRpcError extends Error {
    constructor(readonly code: number, message: string) {
        super(message);
    }
}

const invalid = (message: string) => new McpAppRpcError(-32602, message);

const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

const errorMessage = (error: Error): string => error.message || String(error);

const messageText = (content: z.infer<typeof messageRequestSchema>['content']): string => {
    const blocks = Array.isArray(content) ? content : [content];
    return blocks.flatMap((block) => {
        const text = textBlockSchema.safeParse(block);
        return text.success ? [text.data.text] : [];
    }).join('\n\n').trim();
};

export function createMcpAppBridge(input: {
    host: McpAppHost;
    document: McpAppDocument;
    view: Pick<McpAppView, 'input' | 'result'>;
    post: (message: McpAppOutgoing) => void;
}) {
    let initialized = false;
    let declaredModes: readonly string[] | undefined;

    const request = async ({ method, params }: McpAppMessage): Promise<object> => {
        if (method === 'ui/initialize') {
            const init = initializeSchema.parse(params ?? {});
            declaredModes = init.appCapabilities?.availableDisplayModes;
            return {
                protocolVersion: init.protocolVersion ?? MCP_APP_PROTOCOL,
                hostInfo: { name: 'openchamber', version: input.host.version },
                hostCapabilities: {
                    openLinks: {},
                    serverTools: {},
                    serverResources: {},
                    logging: {},
                    sandbox: { csp: input.document.csp, permissions: {} },
                },
                hostContext: input.host.context(),
            };
        }

        if (method === 'ping') return {};

        if (method === 'tools/call') {
            const call = toolCallSchema.safeParse(params);
            if (!call.success) throw invalid('tools/call needs a tool name');
            return input.host.call(call.data.name, call.data.arguments ?? {});
        }

        if (method === 'resources/read') {
            const read = readSchema.safeParse(params);
            if (!read.success) throw invalid('resources/read needs a uri');
            const content = await input.host.read(read.data.uri);
            return { contents: content.contents.map(({ type: _type, ...part }) => part) };
        }

        if (method === 'ui/open-link') {
            const link = linkSchema.safeParse(params);
            let url: URL | null = null;
            try {
                url = link.success ? new URL(link.data.url) : null;
            } catch {
                url = null;
            }
            if (!url || !LINK_PROTOCOLS.has(url.protocol)) throw invalid('Invalid URL');
            if (!input.host.userActivated()) throw new McpAppRpcError(-32000, 'Links open only from a click in the view');
            input.host.openLink(url.href);
            return {};
        }

        if (method === 'ui/message') {
            const message = messageRequestSchema.safeParse(params);
            const text = message.success ? messageText(message.data.content) : '';
            if (!text) throw invalid('Invalid message format');
            if (!input.host.userActivated()) throw new McpAppRpcError(-32000, 'Messages are sent only from a click in the view');
            input.host.message(text);
            return {};
        }

        if (method === 'ui/request-display-mode') {
            const request = displayModeRequestSchema.safeParse(params);
            if (!request.success) throw invalid('Unknown display mode');
            const current = input.host.context().displayMode;
            const allowed = input.host.context().availableDisplayModes.includes(request.data.mode)
                && (declaredModes === undefined || declaredModes.includes(request.data.mode))
                && input.host.userActivated();
            return { mode: allowed ? input.host.requestDisplayMode(request.data.mode) : current };
        }

        if (method === 'ui/update-model-context') {
            throw new McpAppRpcError(-32000, 'OpenChamber does not pass context from MCP Apps to the model yet');
        }

        throw new McpAppRpcError(-32601, `Method not found: ${method}`);
    };

    const notify = (method: string, params: McpAppNotificationParams) => {
        if (initialized) input.post({ jsonrpc: '2.0', method, params });
    };

    return {
        receive(message: McpAppMessage): Promise<void> | void {
            const { id, method, params } = message;
            if (id === undefined) {
                if (method === 'ui/notifications/initialized') {
                    if (initialized) return;
                    initialized = true;
                    notify('ui/notifications/tool-input', { arguments: input.view.input });
                    notify('ui/notifications/tool-result', input.view.result);
                    return;
                }
                if (method === 'ui/notifications/size-changed') {
                    const size = sizeSchema.safeParse(params);
                    if (size.success && size.data.height !== undefined) input.host.resize(size.data.height);
                    return;
                }
                if (method === 'notifications/message') {
                    const log = logSchema.parse(params ?? {});
                    input.host.log(log.level, log.data);
                }
                return;
            }
            return request(message).then(
                (result) => input.post({ jsonrpc: '2.0', id, result }),
                (error: Error) => input.post({
                    jsonrpc: '2.0',
                    id,
                    error: {
                        code: error instanceof McpAppRpcError ? error.code : -32000,
                        message: errorMessage(error),
                    },
                }),
            );
        },
        contextChanged(context: Partial<McpAppHostContext>) {
            notify('ui/notifications/host-context-changed', context);
        },
        teardown() {
            if (!initialized) return;
            input.post({ jsonrpc: '2.0', id: 'teardown', method: 'ui/resource-teardown', params: { reason: 'unmounted' } });
            initialized = false;
        },
    };
}

const metaSchema = z.object({
    ui: z.object({
        csp: z.object({
            connectDomains: z.array(z.string()).optional().catch(undefined),
            resourceDomains: z.array(z.string()).optional().catch(undefined),
            frameDomains: z.array(z.string()).optional().catch(undefined),
            baseUriDomains: z.array(z.string()).optional().catch(undefined),
        }).optional().catch(undefined),
        prefersBorder: z.boolean().optional().catch(undefined),
    }).optional().catch(undefined),
}).catch({});

const SOURCE = /^(?:https?|wss?):\/\/(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*(?::(?:\d+|\*))?(?:\/[\w\-./~%]*)?$/i;

const sources = (values: readonly string[] | undefined): string[] => (values ?? []).filter((value) => SOURCE.test(value));

function mcpAppPolicy(csp: McpAppCsp): string {
    const resources = csp.resourceDomains.join(' ');
    const directive = (name: string, values: string) => `${name} ${values}`.trim();
    return [
        "default-src 'none'",
        directive('script-src', `'self' 'unsafe-inline' 'unsafe-eval' blob: data: ${resources}`),
        directive('style-src', `'self' 'unsafe-inline' blob: data: ${resources}`),
        directive('img-src', `'self' data: blob: ${resources}`),
        directive('font-src', `'self' data: blob: ${resources}`),
        directive('media-src', `'self' data: blob: ${resources}`),
        directive('worker-src', `'self' blob: ${resources}`),
        directive('connect-src', csp.connectDomains.join(' ') || "'none'"),
        directive('frame-src', csp.frameDomains.join(' ') || "'none'"),
        "object-src 'none'",
        "form-action 'none'",
        directive('base-uri', csp.baseUriDomains.join(' ') || "'self'"),
    ].join('; ');
}

const decodeBase64 = (value: string): string => new TextDecoder().decode(Uint8Array.from(atob(value), (char) => char.charCodeAt(0)));

const withMcpAppPolicy = (html: string, policy: string): string => (
    `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><script>${SANDBOX_STORAGE_SCRIPT}</script>${html}`
);

export function mcpAppDocument(content: McpAppResource, uri: string): McpAppDocument | null {
    const part = content.contents.find((entry) => entry.uri === uri) ?? content.contents[0];
    if (!part || (part.mimeType !== undefined && !part.mimeType.startsWith('text/html'))) return null;
    const ui = metaSchema.parse(part._meta ?? {}).ui;
    const csp: McpAppCsp = {
        connectDomains: sources(ui?.csp?.connectDomains),
        resourceDomains: sources(ui?.csp?.resourceDomains),
        frameDomains: sources(ui?.csp?.frameDomains),
        baseUriDomains: sources(ui?.csp?.baseUriDomains),
    };
    let html: string;
    try {
        html = part.type === 'text' ? part.text : decodeBase64(part.blob);
    } catch {
        return null;
    }
    return { html: withMcpAppPolicy(html, mcpAppPolicy(csp)), border: ui?.prefersBorder !== false, csp };
}

export function mcpAppStyleVariables(theme: Record<string, string>): Record<string, string> {
    const pick = (name: string): string | undefined => theme[name];
    const entries: Array<[string, string | undefined]> = [
        ['--color-background-primary', pick('--background')],
        ['--color-background-secondary', pick('--card')],
        ['--color-background-tertiary', pick('--muted')],
        ['--color-background-inverse', pick('--foreground')],
        ['--color-background-ghost', 'transparent'],
        ['--color-background-info', pick('--info') && `color-mix(in srgb,${pick('--info')} 12%,transparent)`],
        ['--color-background-danger', pick('--destructive') && `color-mix(in srgb,${pick('--destructive')} 12%,transparent)`],
        ['--color-background-success', pick('--success') && `color-mix(in srgb,${pick('--success')} 12%,transparent)`],
        ['--color-background-warning', pick('--warning') && `color-mix(in srgb,${pick('--warning')} 12%,transparent)`],
        ['--color-background-disabled', pick('--muted')],
        ['--color-text-primary', pick('--foreground')],
        ['--color-text-secondary', pick('--muted-foreground')],
        ['--color-text-tertiary', pick('--muted-foreground')],
        ['--color-text-inverse', pick('--background')],
        ['--color-text-info', pick('--info')],
        ['--color-text-danger', pick('--destructive')],
        ['--color-text-success', pick('--success')],
        ['--color-text-warning', pick('--warning')],
        ['--color-text-disabled', pick('--muted-foreground')],
        ['--color-text-ghost', pick('--muted-foreground')],
        ['--color-border-primary', pick('--border')],
        ['--color-border-secondary', pick('--border')],
        ['--color-border-tertiary', pick('--border')],
        ['--color-border-inverse', pick('--background')],
        ['--color-border-ghost', 'transparent'],
        ['--color-border-info', pick('--info')],
        ['--color-border-danger', pick('--destructive')],
        ['--color-border-success', pick('--success')],
        ['--color-border-warning', pick('--warning')],
        ['--color-border-disabled', pick('--border')],
        ['--color-ring-primary', pick('--primary')],
        ['--color-ring-secondary', pick('--border')],
        ['--color-ring-inverse', pick('--background')],
        ['--color-ring-info', pick('--info')],
        ['--color-ring-danger', pick('--destructive')],
        ['--color-ring-success', pick('--success')],
        ['--color-ring-warning', pick('--warning')],
        ['--font-sans', pick('--font-sans')],
        ['--font-mono', pick('--font-mono')],
        ['--font-text-sm-size', pick('--oc-text')],
        ['--border-radius-md', pick('--radius')],
    ];
    return Object.fromEntries(entries.flatMap(([name, value]) => (value ? [[name, value]] : [])));
}
