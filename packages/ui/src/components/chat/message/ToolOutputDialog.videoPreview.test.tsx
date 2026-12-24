import { afterAll, expect, test } from 'bun:test';
import { act } from 'react';
import type { RuntimeAPIs } from '@/lib/api/types';
import type { RelayTunnelClient } from '@/lib/relay/tunnel-client';
import { installDom } from '../engine/native/testing/dom';

const browserFetch = globalThis.fetch;
const dom = installDom();
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { default: ToolOutputDialog } = await import('./ToolOutputDialog');
const { SyncProvider } = await import('@/sync/sync-context');
const { OpenCode } = await import('@opencode/client');
const { clearRuntimeUrlAuthToken, setRuntimeUrlAuthToken } = await import('@/lib/runtime-auth');
const { attachmentVideoSource } = await import('@/lib/messages/attachmentPreview');
const { videoReadTarget, readVideoFile } = await import('@/lib/video/poster');
const { fileReferenceNoteText } = await import('@/sync/attachment-files');
const { restoredAttachedFile } = await import('@/sync/input-store');
const { createRuntimeUrlResolver, getRuntimeUrlResolver, setRuntimeUrlResolver } = await import('@/lib/runtime-url');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { adoptRelayTunnel, deactivateRelayTunnel } = await import('@/lib/relay/runtime-tunnel');
const sdk = OpenCode.make({ baseUrl: 'http://localhost', fetch: globalThis.fetch });
afterAll(() => dom.restore());

test('a local desktop recording stays on the host in a machine chat and a saved upload stays on its machine', async () => {
    const directory = '/nodes/a1b2c3d4e5f6/repo';
    const path = '/home/demo/Downloads/take.mp4';
    const note = fileReferenceNoteText(path, '24 MB');
    const part = { url: `data:text/plain;base64,${btoa(note)}`, filename: 'take.mp4', mime: 'text/plain' };
    const picked = attachmentVideoSource({ ...part, file: new File([note], 'take.mp4'), localPath: path });
    const sent = attachmentVideoSource(part);
    if (!picked || !('path' in picked) || !sent || !('path' in sent)) throw new Error('Missing recording');
    expect(videoReadTarget(sent, directory)).toBeNull();
    expect(videoReadTarget(sent, '/repo')).toEqual({ path, directory: '/repo', outsideWorkspace: true });
    expect(videoReadTarget({ path }, '/repo')?.outsideWorkspace).toBe(true);
    expect(videoReadTarget({ path: '/repo/clips/take.mp4', reference: 'disk' }, '/repo')?.outsideWorkspace).toBe(false);
    expect(videoReadTarget(picked, directory)).toBeNull();
    const upload = '/tmp/openchamber/1234567890abcdef/take.mp4';
    expect(videoReadTarget({ ...picked, path: upload }, directory)).toEqual({ path: upload, directory, outsideWorkspace: true });
    const fetch = globalThis.fetch;
    const requests: URL[] = [];
    try {
        Object.defineProperty(window, '__OPENCHAMBER_ELECTRON__', { configurable: true, value: { runtime: 'electron' } });
        expect(videoReadTarget(picked, directory)).toEqual({ path, directory: '', outsideWorkspace: true });
        const restored = restoredAttachedFile({ filename: path, url: part.url, mimeType: part.mime });
        const rewound = attachmentVideoSource({ ...part, url: restored.dataUrl, file: restored.file, localPath: restored.agentPath });
        if (!rewound || !('path' in rewound)) throw new Error('Missing rewound recording');
        expect(videoReadTarget(rewound, directory)).toBeNull();
        globalThis.fetch = async input => {
            requests.push(new URL(input instanceof Request ? input.url : String(input), window.location.origin));
            return new Response('clip');
        };
        await readVideoFile(picked, directory, new AbortController().signal);
        expect(requests[0].searchParams.has('directory')).toBe(false);
        expect(requests[0].searchParams.get('path')).toBe(path);
        expect(requests[0].searchParams.get('allowOutsideWorkspace')).toBe('true');
    } finally {
        Reflect.deleteProperty(window, '__OPENCHAMBER_ELECTRON__');
        globalThis.fetch = fetch;
    }
});

test('a saved clip retries a failed seek with the current runtime token, restores time and rate, then stops on repeated errors', async () => {
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    const path = '/tmp/openchamber/1234567890abcdef/take.mp4';
    const popup = { open: true, title: 'take.mp4', content: '', video: { path } };
    const previous = getRuntimeUrlResolver();
    try {
        setRuntimeUrlResolver(createRuntimeUrlResolver({ apiBaseUrl: 'http://127.0.0.1:3001' }));
        setRuntimeUrlAuthToken('first', Date.now() + 60_000);
        await act(async () => {
            root.render(<SyncProvider sdk={sdk} directory=""><I18nProvider>
                <ToolOutputDialog popup={popup} onOpenChange={() => {}} isMobile={false} />
            </I18nProvider></SyncProvider>);
        });
        const player = document.querySelector('video')!;
        const original = new URL(player.src);
        expect(original.pathname).toBe('/api/fs/raw');
        expect(original.searchParams.get('path')).toBe(path);
        expect(original.searchParams.get('oc_url_token')).toBe('first');
        player.currentTime = 7;
        player.playbackRate = 1.5;
        setRuntimeUrlAuthToken('second', Date.now() + 60_000);
        await act(async () => { player.dispatchEvent(new Event('error')); });
        expect(new URL(player.src).searchParams.get('oc_url_token')).toBe('second');
        player.currentTime = 0;
        player.playbackRate = 1;
        await act(async () => { player.dispatchEvent(new Event('loadedmetadata')); });
        expect(player.currentTime).toBe(7);
        expect(player.playbackRate).toBe(1.5);
        await act(async () => { player.dispatchEvent(new Event('error')); });
        expect(document.querySelector('[data-video-viewer] [role="status"]')).not.toBeNull();
    } finally {
        await act(async () => root.unmount());
        clearRuntimeUrlAuthToken();
        setRuntimeUrlResolver(previous);
    }
});

const SAVED_CLIP = { open: true, title: 'take.mp4', content: '', video: { path: '/tmp/openchamber/1234567890abcdef/take.mp4' } };

test('over the relay the player loads a saved clip past the 10 MB file viewer limit', async () => {
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    const tunnel: RelayTunnelClient = {
        fetch: async () => new Response('clip', { headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(24 * 1024 * 1024) } }),
        openWebSocket() { throw new Error('unused'); },
        getStatus: () => ({ state: 'connected' }),
        subscribeStatus: () => () => undefined,
        retry: () => undefined,
        close: () => undefined,
    };
    adoptRelayTunnel({ relayUrl: 'wss://relay.example/ws', serverId: 'srv_test', hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'eA', y: 'eQ' } }, tunnel);
    let markLoaded = () => {};
    const loaded = new Promise<void>(resolve => { markLoaded = resolve; });
    const create = URL.createObjectURL;
    URL.createObjectURL = blob => {
        markLoaded();
        return create(blob);
    };
    try {
        await act(async () => {
            root.render(<SyncProvider sdk={sdk} directory=""><I18nProvider>
                <ToolOutputDialog popup={SAVED_CLIP} onOpenChange={() => {}} isMobile />
            </I18nProvider></SyncProvider>);
        });
        await act(() => loaded);
        expect(document.querySelector('video')?.src.startsWith('blob:')).toBe(true);
    } finally {
        URL.createObjectURL = create;
        await act(async () => root.unmount());
        deactivateRelayTunnel();
    }
});

test('a clip the VS Code bridge refuses opens in the editor and closes the player', async () => {
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    const opened: string[] = [];
    const changes: boolean[] = [];
    let markClosed = () => {};
    const closed = new Promise<void>(resolve => { markClosed = resolve; });
    const unavailable = (): never => { throw new Error('The player must not call this runtime API'); };
    const runtime: RuntimeAPIs = {
        runtime: { platform: 'vscode', isDesktop: false, isVSCode: true },
        editor: { openFile: async path => { opened.push(path); }, openDiff: async () => undefined },
        get terminal() { return unavailable(); },
        get git() { return unavailable(); },
        get files() { return unavailable(); },
        get settings() { return unavailable(); },
        get permissions() { return unavailable(); },
        get notifications() { return unavailable(); },
        get sourceControl() { return unavailable(); },
    };
    const fetch = globalThis.fetch;
    const reader = Object.getOwnPropertyDescriptor(globalThis, 'FileReader');
    try {
        Object.defineProperty(window, '__VSCODE_CONFIG__', { configurable: true, value: {} });
        Object.defineProperty(globalThis, 'FileReader', { configurable: true, value: dom.window.FileReader });
        globalThis.fetch = async input => {
            const url = input instanceof Request ? input.url : String(input);
            return url.includes('/api/fs/raw') ? new Response('{}', { status: 413 }) : new Response('[]', { headers: { 'Content-Type': 'application/json' } });
        };
        await act(async () => {
            root.render(<RuntimeAPIContext.Provider value={runtime}><SyncProvider sdk={sdk} directory=""><I18nProvider>
                <ToolOutputDialog popup={SAVED_CLIP} onOpenChange={next => {
                    changes.push(next);
                    markClosed();
                }} isMobile={false} />
            </I18nProvider></SyncProvider></RuntimeAPIContext.Provider>);
        });
        await closed;
        expect(opened).toEqual([SAVED_CLIP.video.path]);
        expect(changes).toEqual([false]);
    } finally {
        await act(async () => root.unmount());
        Reflect.deleteProperty(window, '__VSCODE_CONFIG__');
        globalThis.fetch = fetch;
        if (reader) Object.defineProperty(globalThis, 'FileReader', reader);
        else Reflect.deleteProperty(globalThis, 'FileReader');
    }
});

test('Share passes the video bytes to the platform and omits the action without file sharing support', async () => {
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    const url = 'data:video/mp4;base64,Y2xpcA==';
    const popup = { open: true, title: 'recording.mp4', content: '', video: { url } };
    const render = () => act(async () => {
        root.render(<SyncProvider sdk={sdk} directory=""><I18nProvider>
            <ToolOutputDialog popup={popup} onOpenChange={() => {}} isMobile={false} />
        </I18nProvider></SyncProvider>);
    });
    const shared: File[] = [];
    const fetch = globalThis.fetch;
    try {
        await render();
        expect(document.querySelector('[aria-label="Share"]')).toBeNull();
        Object.defineProperties(navigator, {
            canShare: { configurable: true, value: () => true },
            share: { configurable: true, value: async ({ files }: { files: File[] }) => { shared.push(...files); } },
        });
        globalThis.fetch = browserFetch;
        await render();
        expect(document.querySelector('video')?.src).toBe(url);
        await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="Share"]')!.click(); });
        expect(shared[0].name).toBe('recording.mp4');
        expect(await shared[0].text()).toBe('clip');
    } finally {
        Reflect.deleteProperty(navigator, 'canShare');
        Reflect.deleteProperty(navigator, 'share');
        globalThis.fetch = fetch;
        await act(async () => root.unmount());
    }
});

for (const phone of [false, true]) {
    test(`the ${phone ? 'phone' : 'card'} viewer releases its clip on close and unmount and exposes the player to footer actions`, async () => {
        dom.window.happyDOM.setViewport({ width: phone ? 390 : 1300, height: 844 });
        const root = createRoot(document.body.appendChild(document.createElement('div')));
        const file = new File(['clip'], 'working.mp4', { type: 'video/mp4' });
        const changes: boolean[] = [];
        const render = (open: boolean) => act(async () => {
            root.render(<SyncProvider sdk={sdk} directory=""><I18nProvider>
                <ToolOutputDialog popup={{ open, title: file.name, content: '', video: { file } }}
                    onOpenChange={next => changes.push(next)} isMobile={phone}
                    videoFooter={player => <button id="seek" onClick={() => { if (player.current) player.current.currentTime = 3; }} />} />
            </I18nProvider></SyncProvider>);
        });
        const player = () => document.querySelector<HTMLVideoElement>(`[data-video-viewer="${phone ? 'phone' : 'card'}"] video`)!;
        const revoked: string[] = [];
        const revoke = URL.revokeObjectURL;
        URL.revokeObjectURL = src => { revoked.push(src); revoke(src); };
        try {
            await render(true);
            const src = player().src;
            expect(src.startsWith('blob:')).toBe(true);
            expect(player().controls).toBe(true);
            expect(player().autoplay).toBe(false);
            document.getElementById('seek')!.click();
            expect(player().currentTime).toBe(3);
            await act(async () => {
                if (phone) document.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click();
                else window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
            });
            expect(changes).toEqual([false]);
            await render(false);
            expect(revoked).toContain(src);
            await render(true);
            const reopened = player().src;
            expect(reopened).not.toBe(src);
            await act(async () => root.unmount());
            expect(revoked).toContain(reopened);
        } finally {
            URL.revokeObjectURL = revoke;
        }
    });
}
