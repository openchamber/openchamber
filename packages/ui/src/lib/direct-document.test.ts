import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { DIRECT_DOCUMENT_SCHEME, directDocumentFilePath, withDirectDocumentProtocol } from './direct-document';

const TOKEN = 'a'.repeat(48);
const upstream = 'https://edge.example/instance/api/fs/preview/grant-1/repo/site/index.html';
const minted = `${DIRECT_DOCUMENT_SCHEME}://${TOKEN}/repo/site/index.html`;

let dom: Window;
let previousWindow: PropertyDescriptor | undefined;

beforeEach(() => {
  previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  dom = new Window();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: dom });
});

afterEach(async () => {
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
  else Reflect.deleteProperty(globalThis, 'window');
  await dom.happyDOM.close();
});

const setBridge = (bridge: { directDocumentUrl?: (url: string) => string | null | number }) => {
  Object.assign(dom, { __OPENCHAMBER_DESKTOP__: bridge });
};

describe('withDirectDocumentProtocol', () => {
  test('returns the desktop capability when main serves the URL', () => {
    setBridge({ directDocumentUrl: (url: string) => (url === upstream ? minted : null) });
    expect(withDirectDocumentProtocol(upstream)).toBe(minted);
  });

  test('keeps the ordinary URL when there is no bridge, no answer or an error', () => {
    expect(withDirectDocumentProtocol(upstream)).toBe(upstream);
    setBridge({ directDocumentUrl: () => null });
    expect(withDirectDocumentProtocol(upstream)).toBe(upstream);
    setBridge({ directDocumentUrl: () => { throw new Error('refused'); } });
    expect(withDirectDocumentProtocol(upstream)).toBe(upstream);
    setBridge({ directDocumentUrl: () => 42 });
    expect(withDirectDocumentProtocol(upstream)).toBe(upstream);
  });

  test('leaves a relative path alone', () => {
    setBridge({ directDocumentUrl: () => minted });
    expect(withDirectDocumentProtocol('/api/fs/preview/grant-1/x.html')).toBe('/api/fs/preview/grant-1/x.html');
  });
});

describe('directDocumentFilePath', () => {
  test('reads the server grant path back out of a document URL', () => {
    expect(directDocumentFilePath(`${DIRECT_DOCUMENT_SCHEME}://${TOKEN}/repo/site/index.html`))
      .toBe('/repo/site/index.html');
  });

  test('drops the leading slash of a Windows path and ignores other URLs', () => {
    expect(directDocumentFilePath(`${DIRECT_DOCUMENT_SCHEME}://${TOKEN}/C:/site/index.html`)).toBe('C:/site/index.html');
    expect(directDocumentFilePath('https://edge.example/instance/api/fs/preview/grant-1/x.html')).toBeNull();
    expect(directDocumentFilePath('about:srcdoc')).toBeNull();
  });
});
