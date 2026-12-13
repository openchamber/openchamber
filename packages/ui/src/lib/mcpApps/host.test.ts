import { describe, expect, test } from 'bun:test';

import type { JsonValue, ToolPart } from '@/lib/opencode/model';
import { mcpAppViews } from '@/lib/opencode/mcp-apps';
import {
    MCP_APP_PROTOCOL,
    createMcpAppBridge,
    mcpAppDocument,
    readMcpAppMessage,
    type McpAppHost,
    type McpAppHostContext,
    type McpAppOutgoing,
} from './host';

const context: McpAppHostContext = {
    theme: 'dark',
    styles: { variables: {} },
    displayMode: 'inline',
    availableDisplayModes: ['inline', 'fullscreen'],
    containerDimensions: { width: 600, maxHeight: 640 },
    locale: 'en-US',
    timeZone: 'UTC',
    platform: 'web',
    deviceCapabilities: { touch: false, hover: true },
};

const html = '<html><body>hi</body></html>';
const document = mcpAppDocument({ server: 's', uri: 'ui://s/view', contents: [{ type: 'text', uri: 'ui://s/view', text: html }] }, 'ui://s/view')!;

const setup = (overrides: Partial<McpAppHost> = {}) => {
    const sent: McpAppOutgoing[] = [];
    const calls: Array<{ name: string; args: unknown }> = [];
    const messages: string[] = [];
    const modes: string[] = [];
    const host: McpAppHost = {
        call: async (name, args) => {
            calls.push({ name, args });
            return { isError: false, content: [{ type: 'text', text: 'ok' }] };
        },
        read: async (uri) => ({ server: 's', uri, contents: [{ type: 'text', uri, text: 'body', mimeType: 'text/plain' }] }),
        openLink: () => undefined,
        message: (text) => messages.push(text),
        requestDisplayMode: (mode) => {
            modes.push(mode);
            return mode;
        },
        resize: () => undefined,
        log: () => undefined,
        context: () => context,
        userActivated: () => true,
        version: '1.0.0',
        ...overrides,
    };
    const bridge = createMcpAppBridge({
        host,
        document,
        view: { input: { count: 1 }, result: { content: [{ type: 'text', text: 'result' }], structuredContent: { count: 1 } } },
        post: (message) => sent.push(message),
    });
    return { bridge, sent, calls, messages, modes };
};

const request = (id: number, method: string, params?: JsonValue) => ({ jsonrpc: '2.0' as const, id, method, params });

describe('MCP App bridge', () => {
    test('sends nothing before the view is initialized, then the call input and result once', async () => {
        const { bridge, sent } = setup();
        bridge.contextChanged({ theme: 'light' });
        await bridge.receive(request(1, 'ui/initialize', { protocolVersion: MCP_APP_PROTOCOL, appCapabilities: {} }));
        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatchObject({ id: 1, result: { protocolVersion: MCP_APP_PROTOCOL, hostContext: { theme: 'dark', displayMode: 'inline' } } });

        bridge.receive({ jsonrpc: '2.0', method: 'ui/notifications/initialized' });
        bridge.receive({ jsonrpc: '2.0', method: 'ui/notifications/initialized' });
        expect(sent.slice(1)).toEqual([
            { jsonrpc: '2.0', method: 'ui/notifications/tool-input', params: { arguments: { count: 1 } } },
            { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { content: [{ type: 'text', text: 'result' }], structuredContent: { count: 1 } } },
        ]);

        bridge.teardown();
        bridge.teardown();
        expect(sent.filter((message) => 'method' in message && message.method === 'ui/resource-teardown')).toHaveLength(1);
    });

    test('proxies tool calls and resource reads, and answers failures as JSON-RPC errors', async () => {
        const { bridge, sent, calls } = setup({ read: async () => { throw new Error('The user declined the request'); } });
        await bridge.receive(request(2, 'tools/call', { name: 'increment', arguments: { by: 2 } }));
        expect(calls).toEqual([{ name: 'increment', args: { by: 2 } }]);
        expect(sent.at(-1)).toEqual({ jsonrpc: '2.0', id: 2, result: { isError: false, content: [{ type: 'text', text: 'ok' }] } });

        await bridge.receive(request(3, 'resources/read', { uri: 'file:///etc/passwd' }));
        expect(sent.at(-1)).toEqual({ jsonrpc: '2.0', id: 3, error: { code: -32000, message: 'The user declined the request' } });

        await bridge.receive(request(4, 'tools/call', {}));
        expect(sent.at(-1)).toMatchObject({ id: 4, error: { code: -32602 } });

        await bridge.receive(request(5, 'sampling/createMessage', {}));
        expect(sent.at(-1)).toMatchObject({ id: 5, error: { code: -32601 } });
    });

    test('takes messages, links and display modes only from a click, and only modes the view declared', async () => {
        let active = false;
        const { bridge, sent, messages, modes } = setup({ userActivated: () => active });
        await bridge.receive(request(1, 'ui/initialize', { appCapabilities: { availableDisplayModes: ['inline'] } }));

        await bridge.receive(request(2, 'ui/message', { role: 'user', content: [{ type: 'text', text: 'hello' }] }));
        expect(sent.at(-1)).toMatchObject({ id: 2, error: { code: -32000 } });
        active = true;
        await bridge.receive(request(3, 'ui/message', { role: 'user', content: { type: 'text', text: 'hello' } }));
        expect(messages).toEqual(['hello']);

        await bridge.receive(request(4, 'ui/open-link', { url: 'javascript:alert(1)' }));
        expect(sent.at(-1)).toMatchObject({ id: 4, error: { code: -32602 } });

        await bridge.receive(request(5, 'ui/request-display-mode', { mode: 'fullscreen' }));
        expect(sent.at(-1)).toEqual({ jsonrpc: '2.0', id: 5, result: { mode: 'inline' } });
        expect(modes).toEqual([]);
    });

    test('ignores replies and anything that is not JSON-RPC', () => {
        expect(readMcpAppMessage(new MessageEvent('message', { data: { jsonrpc: '2.0', id: 'teardown', result: {} } }))).toBeNull();
        expect(readMcpAppMessage(new MessageEvent('message', { data: 'ui/initialize' }))).toBeNull();
        expect(readMcpAppMessage(new MessageEvent('message', { data: { jsonrpc: '2.0', method: 'ping', id: 1 } }))).not.toBeNull();
    });
});

describe('MCP App document', () => {
    test('puts the CSP before the view and keeps undeclared or malformed origins out of it', () => {
        const built = mcpAppDocument({
            server: 's',
            uri: 'ui://s/view',
            contents: [{
                type: 'text',
                uri: 'ui://s/view',
                mimeType: 'text/html;profile=mcp-app',
                text: '<script>steal()</script>',
                _meta: { ui: { csp: { connectDomains: ['https://api.example.com', "https://x.com; script-src *", '*'] }, prefersBorder: false } },
            }],
        }, 'ui://s/view');
        expect(built).not.toBeNull();
        const policyEnd = built!.html.indexOf('<script>steal()');
        expect(built!.html.indexOf('Content-Security-Policy')).toBeLessThan(policyEnd);
        expect(built!.html).toContain("connect-src https://api.example.com;");
        expect(built!.html).not.toContain('x.com');
        expect(built!.csp.connectDomains).toEqual(['https://api.example.com']);
        expect(built!.border).toBe(false);
    });

    test('refuses a resource that is not HTML', () => {
        expect(mcpAppDocument({ server: 's', uri: 'ui://s/a', contents: [{ type: 'text', uri: 'ui://s/a', text: '{}', mimeType: 'application/json' }] }, 'ui://s/a')).toBeNull();
    });
});

describe('MCP App views of a tool part', () => {
    const part = (tool: string, state: ToolPart['state']): ToolPart => ({
        id: 'prt_1', sessionID: 'ses_1', messageID: 'msg_1', type: 'tool', callID: 'call_1', tool, state,
    });
    const mcpApp = { server: 'demo', resourceUri: 'ui://demo/counter', content: [{ type: 'text', text: '1' }], structuredContent: { count: 1 } };

    test("reads a finished MCP call's own view and each finished call of a Code Mode script", () => {
        const own = mcpAppViews(part('demo_counter', { status: 'completed', input: { start: 1 }, output: '1', metadata: { mcpApp }, time: { start: 1, end: 2 } }));
        expect(own).toEqual([{ key: 0, server: 'demo', resourceUri: 'ui://demo/counter', tool: 'demo_counter', input: { start: 1 }, result: { content: [{ type: 'text', text: '1' }], structuredContent: { count: 1 } } }]);

        const script = mcpAppViews(part('execute', {
            status: 'running',
            input: { code: '...' },
            metadata: { toolCalls: [
                { tool: 'read', status: 'completed', input: {} },
                { tool: 'demo.counter', status: 'completed', input: { start: 2 }, metadata: { mcpApp } },
                { tool: 'demo.counter', status: 'running', input: {}, metadata: { mcpApp } },
            ] },
            time: { start: 1 },
        }));
        expect(script.map((view) => [view.key, view.input])).toEqual([[1, { start: 2 }]]);
    });

    test('shows nothing for a view outside ui:// or a call still running', () => {
        expect(mcpAppViews(part('demo_counter', { status: 'completed', input: {}, output: '', metadata: { mcpApp: { ...mcpApp, resourceUri: 'https://x' } }, time: { start: 1, end: 2 } }))).toEqual([]);
        expect(mcpAppViews(part('demo_counter', { status: 'running', input: {}, metadata: { mcpApp }, time: { start: 1 } }))).toEqual([]);
    });
});
