import { Window } from 'happy-dom';

export type TestDom = { readonly window: Window; restore(): Promise<void> };

type Fetch = (input: Request | string | URL) => Promise<Response>;

const defaultFetch: Fetch = async (input) => {
    const pathname = new URL(input instanceof Request ? input.url : String(input), 'http://localhost').pathname;
    if (pathname === '/api/session-warming') return Response.json({ revision: 0, enabled: false, minutes: 60, sessions: [] });
    if (pathname.endsWith('/home')) return Response.json({ home: '/home/test' });
    if (pathname.endsWith('/location')) return Response.json({ directory: '/project', project: { directory: '/project' } });
    if (pathname.includes('event')) return new Response(new ReadableStream({}), { headers: { 'Content-Type': 'text/event-stream' } });
    return Response.json([]);
};

export function installDom(fetch: Fetch = defaultFetch): TestDom {
    const browser = new Window({ url: 'http://localhost/', settings: { device: { prefersReducedMotion: 'no-preference' } } });
    const globals = {
        window: browser, document: browser.document, navigator: browser.navigator, customElements: browser.customElements,
        localStorage: browser.localStorage, HTMLElement: browser.HTMLElement, HTMLAnchorElement: browser.HTMLAnchorElement,
        HTMLButtonElement: browser.HTMLButtonElement, HTMLIFrameElement: browser.HTMLIFrameElement, HTMLDivElement: browser.HTMLDivElement,
        SVGElement: browser.SVGElement, Node: browser.Node, Text: browser.Text, CharacterData: browser.CharacterData,
        NodeList: browser.NodeList, Element: browser.Element, DOMRect: browser.DOMRect, DOMMatrixReadOnly: browser.DOMMatrixReadOnly,
        Event: browser.Event, CustomEvent: browser.CustomEvent, MouseEvent: browser.MouseEvent, PointerEvent: browser.PointerEvent,
        KeyboardEvent: browser.KeyboardEvent, FocusEvent: browser.FocusEvent, Range: browser.Range, DOMParser: browser.DOMParser,
        XMLSerializer: browser.XMLSerializer, MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
        IntersectionObserver: browser.IntersectionObserver, getComputedStyle: browser.getComputedStyle.bind(browser),
        requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
        cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), CSS: browser.CSS, IS_REACT_ACT_ENVIRONMENT: true, fetch,
    };
    const saved = new Map(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    return {
        window: browser,
        async restore() {
            await browser.happyDOM.abort();
            for (const [key, descriptor] of saved) {
                if (descriptor) Object.defineProperty(globalThis, key, descriptor);
                else Reflect.deleteProperty(globalThis, key);
            }
        },
    };
}
