export const location = { origin: 'https://webview.example' };

export function hostMessage(data: unknown, source: unknown = window, origin = location.origin) {
  // Node's MessageEvent constructor only accepts MessagePorts as sources.
  return Object.defineProperty(new MessageEvent('message', { data, origin }), 'source', { value: source });
}
