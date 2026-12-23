import { expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { linkIcon, mountLinkIcon } from './linkIcon';

test('older WebKit can display links without URL.parse', () => {
  const parse = URL.parse;
  try {
    Reflect.deleteProperty(URL, 'parse');
    expect(linkIcon('https://github.com/')?.name).toBe('github-fill');
    expect(linkIcon('https://')).toBeNull();
  } finally {
    URL.parse = parse;
  }
});

test('only public DNS names qualify for Google, without credentials, port or path', () => {
  for (const host of [
    'localhost', 'jira', 'a.local', 'a.lan', 'a.internal.', 'a.corp', 'a.ts.net', 'a.home.arpa',
    'jira.intranet.company.com', 'ci.corp.example.org', 'a.test', 'a.onion', 'host..com',
    '127.1', '10.1.2.3', '0x7f000001', '[::1]', '[::ffff:192.168.1.1]', 'me:pass@docs.example.com',
  ]) expect(linkIcon(`https://${host}/`)?.host).toBeUndefined();
  expect(linkIcon('mailto:user@example.org')).toBeNull();
  expect(linkIcon('https://GitHub.com/org/repo')).toEqual({ name: 'github-fill' });
  expect(linkIcon('https://gitlab.com/')).toEqual({ name: 'gitlab' });
  expect(linkIcon('https://Docs.Example.com:123/path?q=secret#fragment')?.host).toBe('docs.example.com');
});

test('a visible batch requires a fresh, explicit non-enterprise response before assigning an image URL', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  let show: () => Promise<void>;
  const observed = new Set<Element>();
  class Visibility {
    constructor(callback: (entries: { target: Element; isIntersecting: boolean }[], observer: Visibility) => Promise<void>) {
      show = () => callback([...observed].map((target) => ({ target, isIntersecting: true })), this);
    }
    observe(target: Element) { observed.add(target); }
    unobserve(target: Element) { observed.delete(target); }
  }
  Object.assign(globalThis, { window: browser, document: browser.document, IntersectionObserver: Visibility });
  const images: HTMLImageElement[] = [];
  Object.defineProperty(browser.HTMLImageElement.prototype, 'src', {
    configurable: true,
    set(this: HTMLImageElement, value: string) {
      this.setAttribute('data-request', value);
      images.push(this);
    },
  });
  const policy = (enterpriseMode: boolean) => Response.json({ enterpriseMode, source: null, organization: null, policyError: null });
  const request = spyOn(globalThis, 'fetch');
  try {
    for (const response of [policy(true), new Response(null, { status: 404 }), new Response(null, { status: 503 }), policy(false)]) {
      request.mockResolvedValueOnce(response);
      const frame = document.body.appendChild(document.createElement('span'));
      const icon = linkIcon('https://docs.example.com:8080/x?token=secret');
      if (!icon) throw new Error('Missing link icon');
      const dispose = mountLinkIcon(frame, icon);
      const removed = document.body.appendChild(document.createElement('span'));
      const cancel = mountLinkIcon(removed, icon);
      expect(images).toHaveLength(0);
      const result = show!();
      cancel?.();
      await result;
      expect(frame.querySelector('use')?.getAttribute('href')).toBe('#oc-global');
      dispose?.();
    }
    expect(request).toHaveBeenCalledTimes(4);
    expect(images).toHaveLength(1);
    const url = new URL(images[0]!.getAttribute('data-request')!);
    expect(url.origin).toBe('https://t2.gstatic.com');
    expect(url.searchParams.get('url')).toBe('https://docs.example.com');
    expect(images[0]!.referrerPolicy).toBe('no-referrer');
  } finally {
    request.mockRestore();
    await browser.happyDOM.close();
  }
});
