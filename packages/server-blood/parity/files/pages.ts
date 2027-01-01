// Invented development servers, each on its own port, for the list and the tunnel.
import net from 'node:net';
import { PNG } from './scenes.ts';

const FIRST = 4710;
const html = (head: string, status = '200 OK', more = '') => `HTTP/1.1 ${status}\r\ncontent-type: text/html; charset=utf-8\r\n${more}connection: close\r\n\r\n<!doctype html><html><head>${head}</head><body>here</body></html>`;
const move = (to: string, status = '302 Found') => `HTTP/1.1 ${status}\r\nlocation: ${to}\r\ncontent-length: 0\r\nconnection: close\r\n\r\n`;
const file = (type: string, data: Buffer) => Buffer.concat([Buffer.from(`HTTP/1.1 200 OK\r\ncontent-type: ${type}\r\ncontent-length: ${data.length}\r\nconnection: close\r\n\r\n`), data]);
const png = Buffer.from(PNG, 'base64');
const none = 'HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n';
// An icon file with a 16 px and a 32 px image. The second is the one to show.
const ico = (() => {
  const head = Buffer.alloc(6 + 32);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(2, 4);
  [16, 32].forEach((width, i) => { const at = 6 + i * 16; head[at] = width; head[at + 1] = width; head.writeUInt16LE(1, at + 4); head.writeUInt16LE(32, at + 6); head.writeUInt32LE(40 + i, at + 8); head.writeUInt32LE(38 + i * 40, at + 12); });
  return Buffer.concat([head, Buffer.alloc(40, 1), Buffer.alloc(41, 2)]);
})();
type Answer = string | Buffer | null;
const sites: ((path: string, port: number) => Answer)[] = [
  (path) => (path === '/' ? html('<title>Shop &amp; &#1057;клад &lt;1&gt;\n  two</title><link rel="shortcut icon" href="/icon.png">') : path === '/icon.png' ? file('image/png', png) : none),
  (path) => (path === '/' ? html('<!-- <title>no</title> --><script>"<title>no</title>"</script><TITLE data-a>Icon file</TITLE>') : path === '/favicon.ico' ? file('image/x-icon', ico) : none),
  (path, port) => (path === '/' ? move('/app/') : path === '/app/' ? html("<title></title><link href='pic.svg' rel=icon>") : path === '/app/pic.svg' ? file('image/svg+xml', Buffer.from('<svg/>')) : path === '/away' ? move(`http://localhost:${port}/app/`) : none),
  () => move('http://example.invalid/'),
  () => 'HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 2\r\nconnection: close\r\n\r\n{}',
  () => html('<title>Broken build</title>', '500 Internal Server Error'),
  () => html('<title>Missing</title>', '404 Not Found'),
  () => null,
  () => html(`<title>${'Довга назва 😀 '.repeat(20)}</title><link rel="icon" href="data:image/png;base64,${PNG}">`),
  () => 'not http at all\r\n\r\n',
  () => move('/'),
  (path) => (path === '/' ? html('<title>Big icon</title><link rel="icon" href="/big.png">') : path === '/big.png' ? file('image/png', Buffer.alloc(40_000, 7)) : path === '/favicon.ico' ? file('image/png', png) : none),
  (path) => (path === '/' ? html('<title>Foreign icon</title><link rel="icon" href="http://127.0.0.1:1/x.png">') : none),
  (path) => (path === '/' ? html('<meta charset="utf-8"><title>Pieces</title>', '200 OK', 'transfer-encoding: chunked\r\n').replace(/\r\n\r\n([^]*)$/, (_all, body: string) => `\r\n\r\n${Buffer.byteLength(body).toString(16)}\r\n${body}\r\n0\r\n\r\n`) : none),
];
export const pagePorts = sites.map((_site, i) => FIRST + i);
export async function startPages(): Promise<() => void> {
  const servers = await Promise.all(sites.map((site, i) => new Promise<net.Server>((done) => {
    const port = FIRST + i;
    const server = net.createServer((socket) => {
      let asked = '';
      socket.on('error', () => {});
      socket.on('data', (piece) => {
        asked += piece.toString('latin1');
        if (!asked.includes('\r\n\r\n')) return;
        const answer = site(asked.split(' ')[1] ?? '', port);
        if (answer !== null) socket.end(answer);
      });
    });
    // One is on the newer loopback address only. Whether localhost finds it depends on the machine, so it shows no page.
    server.listen(port, i === 9 ? '::1' : i === 5 ? '0.0.0.0' : '127.0.0.1', () => { done(server); });
  })));
  return () => { for (const server of servers) server.close(); };
}
